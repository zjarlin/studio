/**
 * 浏览器可安全 import 的那一半：变更报告形状、配置差异与 volatile 判定，以及
 * outer/inner 双 Fiber 的插件条目。
 *
 * 这里一行 `node:` 都没有（`grep -c 'node:'` 为 0），所以前端插件市场可以直接
 * `import '@zjarlin/plugin-loader'`。前端市场用条目管「装/卸/重试/依赖消失」，
 * 后端 `runtime_plugin` 行用 `EntryChange` 决定「写哪几列」。同一份判据，两端各跑一次；
 * 各写一份的结果必然是「界面说装好了、刷新后又没了」。
 *
 * 解析锚点（`createModuleAnchor`）在 `backend/`：它读写 `.plugins/` 目录、拼 `import.meta.url`，
 * 只有 Node/Bun 那边能用。
 *
 * **禁止**写 `export *`：本包入口 `backend/index.ts` 会被 Cordis 当插件装载，
 * 顶层的 `name` / `inject` / `Config` 是插件元数据，被同名导出顶掉会让插件永远 PENDING。
 */
export {
  entryChangeKind,
  entryChangeRow,
  type EntryChange,
  type EntryChangeKind,
  type EntryShape,
} from "./change/index.ts"

export {
  applyVolatile,
  configDiff,
  describeConfigDiff,
  equalExceptVolatile,
  type ConfigDiff,
  type ConfigPath,
  type VolatileApplyResult,
  type VolatilePath,
  type VolatilePaths,
} from "./reload/diff.ts"

export {
  createPluginEntry,
  type PluginEntry,
  type PluginEntryOptions,
  type PluginEntryPhase,
  type PluginEntryUpdateResult,
} from "./entry/index.ts"
