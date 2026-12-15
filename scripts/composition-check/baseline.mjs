// 页面组合门禁的例外台账。
//
// 与 `frontend-architecture-check/baseline.json` 同一口径：例外不是关掉规则，而是把
// 「这一处暂时不合规、为什么、哪一批迁走」写进仓库。`rule + file + symbol` 唯一；
// 代码合规后条目仍留着视为失效，门禁报红要求删除。
import { existsSync, readFileSync } from "node:fs";

export const BASELINE_FILE = "baseline.json";

export function readBaseline(appRoot, dir) {
  const file = `${appRoot}/${dir}/${BASELINE_FILE}`;
  if (!existsSync(file)) return { exceptions: [], file };
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return {
      exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [],
      file,
    };
  } catch (error) {
    throw new Error(`例外台账解析失败：${file}\n${error.message}`);
  }
}

export function matchesException(exception, item) {
  if (exception.rule !== item.rule) return false;
  if (exception.file !== item.file) return false;
  if (exception.symbol !== undefined && exception.symbol !== item.symbol)
    return false;
  if (exception.line !== undefined && exception.line !== item.line)
    return false;
  return true;
}

/** 分成「仍被例外豁免」「真实违规」与「从未命中的过期例外」。 */
export function splitByBaseline(items, exceptions) {
  const used = new Set();
  const violations = [];
  for (const item of items) {
    const index = exceptions.findIndex((exception) =>
      matchesException(exception, item),
    );
    if (index >= 0) used.add(index);
    else violations.push(item);
  }
  const stale = exceptions.filter((_, index) => !used.has(index));
  return { violations, stale };
}

export function validateExceptions(exceptions) {
  const problems = [];
  exceptions.forEach((exception, index) => {
    const at = `exceptions[${index}]`;
    if (!exception.rule) problems.push(`${at} 缺少 rule`);
    if (!exception.file) problems.push(`${at} 缺少 file`);
    if (!exception.reason) problems.push(`${at} 缺少 reason（为什么现在不改）`);
    if (!exception.plan) problems.push(`${at} 缺少 plan（哪一批迁走）`);
  });
  return problems;
}

export function defaultException(item) {
  const reasonByRule = {
    "style-layout-declaration":
      "该 <style> 块仍有可原子化声明，按批次迁移到原子类 / 高阶件",
    "style-block-unexplained":
      "该块还有可原子化声明，且没有 composition-allow 说明为什么原子类表达不了",
    "page-deep-element":
      "页面仍在直接覆盖 Element Plus 内部结构，尚未改走 props/slots 或包装件",
    "page-static-style": "页面仍有字面量 style，尚未改原子类或数据驱动样式",
    "page-grid-template":
      "页面仍手写 grid-template-columns，尚未改用 SplitPane / CardMatrix / 原子 grid",
    "page-inline-form-fields":
      "字段仍是页面里的字面量 el-form-item，批 6 外置为 FormSchema[]",
    "shared-mode-branch":
      "根层级仍用 variant/mode 切整段模板，尚未改用 density / span / 插槽",
    "dead-literal-branch":
      "字面量联合的取值在所有调用点都不可达，尚未删除或明确外部契约",
    "theme-token-shortcut":
      "模板仍写可直接映射的 --el-* 长串，尚未改 uno.config.ts 的语义类",
    "alpha-silently-dropped":
      "颜色 / 阴影类名生成成功但 alpha 被静默丢弃，尚未补规则或改用 color-mix",
  };
  const planByRule = {
    "style-layout-declaration":
      "按 docs/features/page-composition 的批次迁移到原子类 / 高阶件",
    "style-block-unexplained":
      "迁移到原子类，或在块内写 composition-allow 说明",
    "page-deep-element":
      "批次 1–5 改为组件 props/slots，不在页面改 Element Plus 内部结构",
    "page-static-style": "批次 1–5 改为原子类或数据驱动样式",
    "page-grid-template": "迁移到 SplitPane / CardMatrix",
    "page-inline-form-fields": "批次 6 外置为 FormSchema[]",
    "shared-mode-branch": "差异改用 density / span / 插槽表达",
    "dead-literal-branch": "删除不可达分支，或明确外部消费契约",
    "theme-token-shortcut": "批次 1–5 改用 uno.config.ts 的语义类",
    "alpha-silently-dropped": "补 uno.config.ts 规则，或改用 color-mix",
  };
  return {
    rule: item.rule,
    file: item.file,
    ...(item.symbol ? { symbol: item.symbol } : {}),
    reason:
      reasonByRule[item.rule] ??
      "页面组合迁移尚未覆盖到该文件；原因与迁移批次见 plan",
    plan: planByRule[item.rule] ?? "按 docs/features/page-composition 批次迁移",
  };
}
