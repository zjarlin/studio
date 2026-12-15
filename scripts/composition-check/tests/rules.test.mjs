// `composition-check` 门禁规则的正负夹具。
//
// 每条规则都要有「坏样本能抓到、合规样本不误报」；尤其是 C1b / C6 / C9，
// 它们的判据稍微放宽就会退化成恒真或恒假。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkGeneratorRules, checkStaticRules } from "../rules.mjs";

const roots = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "composition-rules-"));
  roots.push(root);
  return root;
}
function write(root, rel, content = "") {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}
function cleanup() {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
}
function run(root) {
  const sources = [];
  const collect = (dir) => {
    if (!readdirSync(dir, { withFileTypes: true }).length) return;
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      if (name.isDirectory()) collect(full);
      else if (name.name.endsWith(".vue"))
        sources.push({ file: full, text: readFileSync(full, "utf8") });
    }
  };
  collect(join(root, "studio/packages"));
  return checkStaticRules({ root, sources, extraDirs: [join(root, "ui/src")] });
}
const rules = (result) => result.findings.map((item) => item.rule);

const page = (body) =>
  `<template>${body}</template>\n<script setup>defineOptions({ name: 'Page' })</script>\n`;
const stylePage = (body, css) => `${page(body)}<style scoped>${css}</style>\n`;

test("C1/C1b 可原子化声明报红；块内 composition-allow 只消除 C1b", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    stylePage(
      '<div class="a"/>',
      ".a{display:flex;color:var(--el-text-color-regular)}",
    ),
  );
  const bad = run(root);
  assert.ok(rules(bad).includes("style-layout-declaration"));
  assert.ok(rules(bad).includes("style-block-unexplained"));
  const c1 = bad.findings.find(
    (item) => item.rule === "style-layout-declaration",
  );
  assert.equal(c1.symbol, "layout=1;skin=1");

  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    stylePage(
      '<div class="a"/>',
      "/* composition-allow: 第三方子组件的动态尺寸只能写 CSS */\n.a{display:flex;color:red}",
    ),
  );
  const explained = run(root);
  assert.ok(rules(explained).includes("style-layout-declaration"));
  assert.ok(!rules(explained).includes("style-block-unexplained"));
  cleanup();
});

test("C2/C3/C4 页面内部选择器、字面量 style、手写 grid 分栏", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    stylePage(
      '<div style="height: 20px"><span :style="rowStyle"/></div>',
      ".a{grid-template-columns:minmax(200px,268px) minmax(0,1fr)}\n:deep(.el-input__wrapper){padding:0}",
    ),
  );
  const result = run(root);
  const got = rules(result);
  assert.ok(got.includes("page-deep-element"));
  assert.ok(got.includes("page-static-style"));
  assert.ok(got.includes("page-grid-template"));
  // `:style` 是数据驱动，不报。
  assert.equal(
    result.findings.filter((item) => item.rule === "page-static-style").length,
    1,
  );
  cleanup();
});

test("C5 单文件 ≥6 个 el-form-item 报红；走 FormSchema 不报", () => {
  const fields = Array.from(
    { length: 6 },
    (_, i) => `<el-form-item label="f${i}"><el-input/></el-form-item>`,
  ).join("");
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page(`<el-form>${fields}</el-form>`),
  );
  assert.ok(rules(run(root)).includes("page-inline-form-fields"));

  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `${page('<Form :schema="fields" v-model="draft"/>')}<script setup>import { Form } from '@ui-kit/components/form'</script>`,
  );
  assert.ok(!rules(run(root)).includes("page-inline-form-fields"));
  cleanup();
});

test("C5 边界：5 个 el-form-item 不报", () => {
  const fields = Array.from(
    { length: 5 },
    (_, i) => `<el-form-item label="f${i}"><el-input/></el-form-item>`,
  ).join("");
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page(`<el-form>${fields}</el-form>`),
  );
  assert.ok(!rules(run(root)).includes("page-inline-form-fields"));
  cleanup();
});

test("C5 手写表单白名单里的复合控件不报", () => {
  const fields = Array.from(
    { length: 6 },
    (_, i) => `<el-form-item label="f${i}"><el-input/></el-form-item>`,
  ).join("");
  const root = fixture();
  write(
    root,
    "studio/packages/system/system-user/frontend/views/profile/PersonalCenter.vue",
    page(`<el-form>${fields}</el-form>`),
  );
  assert.ok(!rules(run(root)).includes("page-inline-form-fields"));
  cleanup();
});

test("C6 common 包根层级 variant/mode 切整段报红；嵌套与密度差异不报", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/demo/frontend/RootSwitch.vue",
    `<template><section v-if="mode === 'page'">page</section><section v-else>inline</section></template>`,
  );
  assert.ok(rules(run(root)).includes("shared-mode-branch"));

  write(
    root,
    "studio/packages/common/demo/frontend/RootSwitch.vue",
    `<template><div><section v-if="mode === 'page'">page</section></div></template>`,
  );
  assert.ok(!rules(run(root)).includes("shared-mode-branch"));
  cleanup();
});

const decl = (name, def) =>
  `<template><slot/></template>\n<script setup>\ndefineOptions({ name: '${name}' })\ndefineProps<{ variant?: 'inline' | 'page' }>()\nwithDefaults(defineProps<any>(), { variant: '${def}' })\n</script>`;

test("C7 字面量联合的不可达分支报红", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/common/ui-kit/frontend/components/lib/Lib.vue",
    decl("Lib", "inline"),
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    `<script setup>\nimport Lib from '@lib/Lib.vue'\n</script>\n<template><Lib variant="page" /></template>`,
  );
  const result = run(root);
  assert.ok(
    result.findings.some(
      (item) =>
        item.rule === "dead-literal-branch" && item.symbol === "Lib:inline",
    ),
  );
  cleanup();
});

test("C8 已映射的 var(--el-*) 长串报红，未映射的不报", () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page(
      '<div class="flex bg-[var(--el-bg-color)] text-[var(--el-text-color-secondary)] bg-[var(--el-color-danger-light-9)]"/>',
    ),
  );
  const hits = run(root).findings.filter(
    (item) => item.rule === "theme-token-shortcut",
  );
  assert.deepEqual(
    hits.map((item) => item.symbol),
    ["bg-[var(--el-bg-color)] x1", "text-[var(--el-text-color-secondary)] x1"],
  );
  cleanup();
});

test("C9 alpha 被静默丢弃与生成不出的类名都要报红", async () => {
  const root = fixture();
  const file = join(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
  );
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page('<div class="bg-surface/50 content-start-any"/>'),
  );
  const result = run(root);
  assert.ok(result.alphaCandidates.length >= 1);
  assert.ok(
    result.utilityCandidates.some((item) => item.token === "content-start-any"),
  );

  const findings = await checkGeneratorRules({
    root,
    utilityCandidates: result.utilityCandidates,
    alphaCandidates: result.alphaCandidates,
    generate: async (token) => {
      if (token === "bg-surface/50")
        return ".bg-surface\\/50{background-color:var(--el-bg-color);}";
      if (token === "content-start-any") return "";
      return ".ok{display:block}";
    },
  });
  const bySymbol = new Map(findings.map((item) => [item.symbol, item.message]));
  assert.match(bySymbol.get("bg-surface/50 x1"), /没有 color-mix/);
  assert.match(bySymbol.get("content-start-any x1"), /生成不出/);
  assert.equal(readFileSync(file, "utf8").includes("content-start-any"), true);
  cleanup();
});

test("C9 生成器正样本：color-mix 与能生成的类名都不报", async () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page('<div class="bg-surface/50 content-start-any"/>'),
  );
  const result = run(root);
  const findings = await checkGeneratorRules({
    root,
    utilityCandidates: result.utilityCandidates,
    alphaCandidates: result.alphaCandidates,
    generate: async (token) =>
      token === "bg-surface/50"
        ? ".x{background-color:color-mix(in srgb, var(--el-bg-color) 50%, transparent);}"
        : ".x{align-content:start;}",
  });
  assert.deepEqual(findings, []);
  cleanup();
});

test("C9 拼错的语义类名报红；业务类名（text-to-3d-page）不当原子类", async () => {
  const root = fixture();
  write(
    root,
    "studio/packages/biz/demo/frontend/views/demo/index.vue",
    page('<div class="bg-primay text-to-3d-page"/>'),
  );
  const result = run(root);
  assert.ok(
    result.utilityCandidates.some((item) => item.token === "bg-primay"),
  );
  assert.ok(
    !result.utilityCandidates.some((item) => item.token === "text-to-3d-page"),
  );
  const findings = await checkGeneratorRules({
    root,
    utilityCandidates: result.utilityCandidates,
    alphaCandidates: result.alphaCandidates,
    generate: async (token) =>
      token === "bg-primay" ? "" : ".ok{display:block}",
  });
  assert.ok(findings.some((item) => item.symbol === "bg-primay x1"));
  cleanup();
});
