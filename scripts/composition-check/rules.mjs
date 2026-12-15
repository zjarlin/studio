// `composition-check` 的九条规则（C1 / C1b / C2–C9）。
//
// 这里只做「从源码文本到 findings」的纯函数，不读基线、不退出进程；基线比对与退出码
// 在 `cli.mjs`。这样规则层可以拿夹具直接测，避免门禁退化成「跑起来没报错」。
//
// 判据口径以 `docs/features/page-composition/README.md` 为准：
//   * 页面 = `frontend/views/**` ∪ 被这些 views 直接挂载的页面体；
//   * 样式按声明条数分桶，不按物理行数；
//   * C9 的「生成不出」必须真的过 UnoCSS generator，不能只看类名像不像。
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import {
  analyze,
  blankComments,
  classifyCssBlock,
  classifyStyle,
  styleBlocksOf,
  templateOf,
  walkSources,
} from "./analyze.mjs";
import { MANUAL_FORM_WHITELIST } from "../feature-package-check/manual-form-whitelist.mjs";

const VIEW_RE = /\/frontend\/views\/.+\.vue$/;
const VOID = new Set([
  "input",
  "br",
  "img",
  "hr",
  "meta",
  "link",
  "source",
  "area",
  "col",
  "embed",
  "track",
  "wbr",
]);
const ATOMIC_REASON = /(composition-allow|原子类|atomic|uno|tailwind)/i;

const toPosix = (p) => p.split("\\").join("/");
const lineAt = (text, index) => text.slice(0, index).split("\n").length;
const normalize = (text) => text.replace(/\s+/g, " ").trim();

/** `--el-*` → 语义类名。C8 只对这张表里有的变量报「有语义类却写长串」。 */
export const THEME_TOKENS = {
  "--el-color-primary": "primary",
  "--el-color-primary-light-3": "primary-light-3",
  "--el-color-primary-light-5": "primary-light-5",
  "--el-color-primary-light-7": "primary-light-7",
  "--el-color-primary-light-8": "primary-light-8",
  "--el-color-primary-light-9": "primary-light-9",
  "--el-color-danger": "danger",
  "--el-color-success": "success",
  "--el-color-warning": "warning",
  "--el-color-info": "info",
  "--el-bg-color": "surface",
  "--el-bg-color-page": "surface-page",
  "--el-bg-color-overlay": "overlay",
  "--el-fill-color-blank": "field",
  "--el-fill-color": "fill-strong",
  "--el-fill-color-light": "fill",
  "--el-border-color-light": "line",
  "--el-border-color-extra-light": "line-extra",
  "--el-text-color-primary": "strong",
  "--el-text-color-regular": "body",
  "--el-text-color-secondary": "muted",
  "--el-text-color-placeholder": "placeholder",
};

const ALPHA_COLOR =
  /^(bg|text|border)-(primary|danger|success|warning|info|surface|fill)\/(\d+)$/;
const SEMANTIC_CLASS = new RegExp(
  `^(?:bg|text|border)-(?:${Object.values(THEME_TOKENS).join("|")})(?:\\/\\d+)?$`,
);
const CONTENT_CLASS =
  /^content-(?:start-any|start|end|center|between|around|evenly|baseline|stretch|normal)$/;
const UTILITY_PREFIX = /^(?:bg|text|border|shadow)-/;
/** 业务类名常以 `text-…-page` / `bg-…-panel` 这种形状出现，不能把它们当原子类去生成。 */
const NAME_LIKE =
  /-(?:page|workbench|panel|card|form|dialog|list|tree|table|view|layout|wrapper|container|host|slot|content|header|footer|body|title|label|item|group|row|cell|chart|editor|preview|toolbar|actions|nav|menu|tabs|tab|pane|section|shell|canvas|screen|popup|drawer|modal|overlay|picker|uploader|viewer|selector|input|textarea|button|link|badge|tag|icon|logo|avatar|placeholder|empty|error|loading|skeleton|divider|steps|timeline|collapse|accordion|breadcrumb|pagination|tooltip|dropdown|carousel|split|aside|main|hero|banner|callout|notice|alert|toast|message|notification|status|state|meta|summary|detail|details|info|hint|help|tip|note|code|quote|mark|kbd|samp|output|progress|meter|gauge|indicator|spinner|loader)$/;

function findingsForPageUnits(root, sources, report) {
  const views = sources.filter((s) => VIEW_RE.test(toPosix(s.file)));
  const pageFiles = new Map();
  for (const source of views) pageFiles.set(resolve(source.file), source.text);
  for (const body of report.page_bodies) {
    const file = resolve(root, body.file);
    pageFiles.set(file, readFileSync(file, "utf8"));
  }
  return pageFiles;
}

/** 解析 `style scoped src` / `<style scoped src />`；两种写法都要跟随。 */
function externalStyles(file, text) {
  const out = new Set();
  const collect = (attrs) => {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(attrs);
    if (!src) return;
    const target = resolve(dirname(file), src[1]);
    if (existsSync(target)) out.add(target);
  };
  for (const m of text.matchAll(/<style([^>]*?)>([\s\S]*?)<\/style>/g))
    collect(m[1]);
  for (const m of text.matchAll(/<style([^>]*?)\/>/g)) collect(m[1]);
  return [...out];
}

function addOccurrence(findings, root, rule, file, text, pattern, messageOf) {
  const groups = new Map();
  for (const match of text.matchAll(pattern)) {
    const snippet = normalize(match[0]);
    const group = groups.get(snippet) ?? {
      count: 0,
      line: lineAt(text, match.index),
    };
    group.count += 1;
    groups.set(snippet, group);
  }
  for (const [snippet, group] of groups) {
    findings.push({
      rule,
      file: toPosix(relative(root, file)),
      line: group.line,
      symbol: `${snippet} x${group.count}`,
      message: messageOf(snippet, group.count),
    });
  }
}

/** 模板里的静态 class 与 `:class` 里的字符串字面量；动态表达式只取能确定的字符串。 */
export function classTokens(text) {
  const tpl = blankComments(templateOf(text));
  const tokens = [];
  const push = (value, index) => {
    for (const raw of value.split(/\s+/)) {
      const token = raw.trim();
      if (!token) continue;
      tokens.push({ token, line: lineAt(tpl, index + value.indexOf(raw)) });
    }
  };
  for (const m of tpl.matchAll(/(?:^|\s)class\s*=\s*(["'])([\s\S]*?)\1/g))
    push(m[2], m.index);
  for (const m of tpl.matchAll(/(?:^|\s):class\s*=\s*(["'])([\s\S]*?)\1/g)) {
    for (const literal of m[2].matchAll(/'([^']+)'|"([^"]+)"/g))
      push(literal[1] ?? literal[2], m.index);
  }
  return tokens;
}

function isUtilityCandidate(token) {
  const utility = token.split(":").pop() ?? token;
  if (!utility) return false;
  if (utility.includes("["))
    return /^(?:bg|text|border|shadow|rounded|p|m|w|h|gap|content|grid|flex)-/.test(
      utility,
    );
  if (ALPHA_COLOR.test(utility)) return true;
  if (SEMANTIC_CLASS.test(utility)) return true;
  if (CONTENT_CLASS.test(utility)) return true;
  // 扩大到「看起来就是原子类」的 bg-/text-/border-/shadow-，才能抓到 `bg-primay` 这类拼错；
  // 业务类名（`text-to-3d-page`、`bg-panel`）按后缀形状排除，避免把页面 class 当成 Uno 规则。
  if (
    UTILITY_PREFIX.test(utility) &&
    !utility.includes("__") &&
    !utility.includes("--") &&
    !NAME_LIKE.test(utility)
  ) {
    return true;
  }
  return false;
}

/** C6 只认「根层级用 variant/mode 比较式切整段」，不把控件内部的密度/能力差异算进来。 */
export function rootLevelModeBranches(tpl) {
  const src = blankComments(tpl);
  const out = [];
  const stack = [];
  const tagRe =
    /<([A-Za-z][\w.:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>|<\/([A-Za-z][\w.:-]*)\s*>/g;
  for (const m of src.matchAll(tagRe)) {
    if (m[4]) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i] === m[4]) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const name = m[1];
    const attrs = m[2] ?? "";
    const cond =
      /v-(?:if|else-if)\s*=\s*["'][^"']*(variant|mode)\s*===\s*['"]([^'"]+)['"]/.exec(
        attrs,
      );
    if (!stack.length && cond)
      out.push({ tag: name, key: cond[1], value: cond[2], attrs });
    const selfClosed = m[3] || VOID.has(name.toLowerCase());
    if (!selfClosed) stack.push(name);
  }
  return out;
}

/**
 * 静态规则（C1 / C1b / C2–C8）。
 *
 * @returns {{ findings: Array, pageFiles: Map<string,string>, componentFiles: string[], utilityCandidates: Array, alphaCandidates: Array }}
 */
export function checkStaticRules({ root, sources, extraDirs = [] }) {
  const report = analyze({ root, sources, extraDirs });
  const pageFiles = findingsForPageUnits(root, sources, report);
  const componentFiles = report.component_style.files_detail.map((f) =>
    resolve(root, f.file),
  );
  const findings = [];

  // ── C1 / C1b：页面与 ui-kit 组件的样式仍然有可原子化声明 ──
  const styleTargets = new Set();
  for (const file of [...pageFiles.keys(), ...componentFiles]) {
    styleTargets.add(file);
    for (const target of externalStyles(file, readFileSync(file, "utf8")))
      styleTargets.add(target);
  }
  for (const file of styleTargets) {
    const text = readFileSync(file, "utf8");
    const isCss = file.endsWith(".css");
    const blocks = isCss
      ? [{ index: 0, line: 1, css: text, counts: classifyCssBlock(text) }]
      : styleBlocksOf(text);
    const totals = blocks.reduce(
      (acc, block) => ({
        layout: acc.layout + block.counts.layout,
        skin: acc.skin + block.counts.skin,
      }),
      { layout: 0, skin: 0 },
    );
    if (totals.layout + totals.skin > 0) {
      findings.push({
        rule: "style-layout-declaration",
        file: toPosix(relative(root, file)),
        symbol: `layout=${totals.layout};skin=${totals.skin}`,
        message:
          `还有 ${totals.layout + totals.skin} 条可原子化声明` +
          `（布局 ${totals.layout} + 皮肤 ${totals.skin}），应迁原子类或高阶件`,
      });
    }
    blocks.forEach((block, index) => {
      if (block.counts.layout + block.counts.skin === 0) return;
      const comments = [...block.css.matchAll(/\/\*([\s\S]*?)\*\//g)]
        .map((m) => m[1])
        .join(" ");
      if (ATOMIC_REASON.test(comments)) return;
      findings.push({
        rule: "style-block-unexplained",
        file: toPosix(relative(root, file)),
        line: block.line,
        symbol: `block:${index}`,
        message:
          `该 <style> 块还有 ${block.counts.layout + block.counts.skin} 条可原子化声明，` +
          "但没有 `composition-allow:` 注释说明为什么原子类表达不了",
      });
    });
  }

  // ── C2–C4：页面里的 Element Plus 内部选择器、字面量 style、grid 分栏 ──
  for (const [file, text] of pageFiles) {
    const targetFiles = [
      [file, text],
      ...externalStyles(file, text).map((f) => [f, readFileSync(f, "utf8")]),
    ];
    for (const [target, body] of targetFiles) {
      const clean = target.endsWith(".vue") ? blankComments(body) : body;
      addOccurrence(
        findings,
        root,
        "page-deep-element",
        target,
        clean,
        /:deep\(\.el-/g,
        (snippet, count) => `${count} 处 Element Plus 内部选择器：${snippet}`,
      );
      addOccurrence(
        findings,
        root,
        "page-static-style",
        target,
        clean,
        / style="[^"]*"/g,
        (snippet, count) => `${count} 处字面量 style：${snippet}`,
      );
      addOccurrence(
        findings,
        root,
        "page-grid-template",
        target,
        clean,
        /grid-template-columns\s*:[^;}]+/g,
        (snippet, count) => `${count} 处手写分栏：${snippet}`,
      );
    }
  }

  // ── C5：单文件 ≥6 个字面量 el-form-item，且没有走 FormSchema ──
  for (const [file, text] of pageFiles) {
    const tpl = blankComments(templateOf(text));
    const count = [...tpl.matchAll(/<el-form-item\b|<ElFormItem\b/g)].length;
    if (count < 6) continue;
    // 手写表单白名单里的复合控件（规则条件树、连接协议切换、向导等）不是「字段表没外置」，
    // 而是根本不能由一个字段一个控件表达；与 feature-package-check 第十九条共用同一份判据。
    const relativeFile = toPosix(relative(root, file));
    const studioFile = relativeFile.startsWith("studio/")
      ? relativeFile
      : `studio/${relativeFile}`;
    if (
      Object.hasOwn(MANUAL_FORM_WHITELIST, relativeFile) ||
      Object.hasOwn(MANUAL_FORM_WHITELIST, studioFile)
    )
      continue;
    const usesSchema =
      /FormSchema|@ui-kit\/components\/form|<\s*Form\b|:schema\s*=/.test(text);
    if (usesSchema) continue;
    findings.push({
      rule: "page-inline-form-fields",
      file: toPosix(relative(root, file)),
      symbol: `form-items:${count}`,
      message: `${count} 个 el-form-item 仍写在页面里，应外置为 FormSchema[]`,
    });
  }

  // ── C6：packages/common 的根层级用 variant/mode 切整段模板 ──
  for (const source of sources) {
    const rel = toPosix(relative(root, source.file));
    if (
      !rel.startsWith("packages/common/") &&
      !rel.startsWith("studio/packages/common/")
    )
      continue;
    for (const branch of rootLevelModeBranches(templateOf(source.text))) {
      findings.push({
        rule: "shared-mode-branch",
        file: rel,
        symbol: `${branch.tag}:${branch.key}=${branch.value}`,
        message: `根层级用 ${branch.key} === '${branch.value}' 切整段模板；差异应走 density/span/插槽`,
      });
    }
  }

  // ── C7：字面量联合分支不可达（analyze 已按调用点求不动点）──
  for (const variant of report.literal_variants) {
    for (const value of variant.dead_branches) {
      findings.push({
        rule: "dead-literal-branch",
        file: variant.file,
        symbol: `${variant.name}:${value}`,
        message: `${variant.name} 的 ${value} 分支在全部调用点都不可达（调用点 ${variant.call_sites} 个）`,
      });
    }
  }

  // ── C8：模板里已有语义类却仍写 var(--el-*) 长串 ──
  const allFiles = [
    ...sources.map((s) => s.file),
    ...extraDirs.flatMap((dir) => walkSources(dir).map((s) => s.file)),
  ];
  const seenTokens = new Map();
  for (const file of new Set(allFiles)) {
    const text = readFileSync(file, "utf8");
    const tpl = blankComments(templateOf(text));
    for (const m of tpl.matchAll(
      /(?:^|\s)((?:bg|text|border)-\[var\((--el-[a-z0-9-]+)\)\])/g,
    )) {
      const token = m[1];
      const name = THEME_TOKENS[m[2]];
      if (!name) continue;
      const key = `${file}\u0000${token}`;
      const entry = seenTokens.get(key) ?? {
        file,
        token,
        line: lineAt(tpl, m.index),
        count: 0,
      };
      entry.count += 1;
      seenTokens.set(key, entry);
    }
  }
  for (const { file, token, line, count } of seenTokens.values()) {
    const prefix = token.split("-[")[0];
    findings.push({
      rule: "theme-token-shortcut",
      file: toPosix(relative(root, file)),
      line,
      symbol: `${token} x${count}`,
      message: `${count} 处 ${token}；改用语义类 ${prefix}-${THEME_TOKENS[token.match(/var\((--el-[a-z0-9-]+)\)/)?.[1]]}`,
    });
  }

  // ── C9 的候选类名。生成器断言在 `checkGeneratorRules()` 里做 ──
  const utilityCandidates = new Map();
  const alphaCandidates = new Map();
  for (const file of new Set(allFiles)) {
    const text = readFileSync(file, "utf8");
    for (const { token, line } of classTokens(text)) {
      if (!isUtilityCandidate(token)) continue;
      const key = `${file}\u0000${token}`;
      const entry = utilityCandidates.get(key) ?? {
        file,
        token,
        line,
        count: 0,
      };
      entry.count += 1;
      utilityCandidates.set(key, entry);
      if (ALPHA_COLOR.test(token.split(":").pop() ?? token)) {
        const alphaKey = `${file}\u0000${token}`;
        const alphaEntry = alphaCandidates.get(alphaKey) ?? {
          file,
          token,
          line,
          count: 0,
        };
        alphaEntry.count += 1;
        alphaCandidates.set(alphaKey, alphaEntry);
      }
    }
  }

  const unique = new Map();
  for (const item of findings) {
    const key = `${item.rule}\u0000${item.file}\u0000${item.symbol ?? ""}`;
    if (!unique.has(key)) unique.set(key, item);
  }
  const deduped = [...unique.values()].sort((a, b) =>
    `${a.file}:${a.line ?? 0}:${a.rule}`.localeCompare(
      `${b.file}:${b.line ?? 0}:${b.rule}`,
    ),
  );
  return {
    findings: deduped,
    pageFiles,
    componentFiles,
    utilityCandidates: [...utilityCandidates.values()],
    alphaCandidates: [...alphaCandidates.values()],
  };
}

/**
 * C9：真的问 UnoCSS generator。
 *   ① 带斜杠 alpha 的语义色必须输出 `color-mix`；
 *   ② 候选原子类必须生成出 CSS（`content-start-any` 这类没补规则、或拼错的会落空）。
 */
export async function checkGeneratorRules({
  root,
  utilityCandidates,
  alphaCandidates,
  generate,
}) {
  const findings = [];
  const seen = new Set();
  const add = (item, message) => {
    const key = `${item.file}\u0000${item.token}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      rule: "alpha-silently-dropped",
      file: toPosix(relative(root, item.file)),
      line: item.line,
      symbol: `${item.token} x${item.count}`,
      message,
    });
  };
  for (const item of alphaCandidates) {
    const css = await generate(item.token);
    if (css && !css.includes("color-mix")) {
      add(item, `${item.token} 生成成功但没有 color-mix，透明度被静默丢弃`);
    }
  }
  for (const item of utilityCandidates) {
    const css = await generate(item.token);
    if (!css || !css.includes("{")) {
      add(
        item,
        `${item.token} 在 uno.config.ts 下生成不出 CSS（拼错或缺少规则）`,
      );
    }
  }
  findings.sort((a, b) =>
    `${a.file}:${a.line ?? 0}`.localeCompare(`${b.file}:${b.line ?? 0}`),
  );
  return findings;
}

export { walkSources };
