/**
 * 运行期插件装载的机制层：解析锚点 + 双 Fiber 条目。
 *
 * 这个包**不含任何业务插件**，也不认识插件市场、数据库、Vue。它只回答三个问题：
 *
 * 1. 「`import('@scope/plugin')` 在哪找包？」→ {@link createModuleAnchor}；
 * 2. 「依赖消失/回来时插件怎么自己重建？装载失败怎么重试？」→ `shared/entry/` 的 `createPluginEntry`；
 * 3. 「改一个字段要不要重挂整个插件？」→ `shared/reload/diff.ts` 的 `equalExceptVolatile`。
 *
 * ## 为什么不直接用 `@cordisjs/loader`
 *
 * 两条硬理由，都实测过：
 *
 * - 它是 **Node-only** 的（`node:module` 的 internal loader、`node:fs`），前端市场装不了；
 * - 它的符号在 4.1 → 4.2 改名（`Service.config` → `metadata`、`ctx.root` → `ctx[Context.root]`），
 *   而 `@deepseek-ai/cordis-plugin-loader@1.1.0` 的 peer 钉死在 `~4.1.0`。装进来等于
 *   把「升级 Cordis」这件事与「插件系统能不能跑」绑在一起。
 *
 * 我们需要的那 120 行（解析锚点、双 Fiber、变更形状、volatile 对比）已经在这里，
 * 而且是按「编译期插件 + monorepo」这套既定形态写的，没有配置文件那一层的重量。
 *
 * **禁止**在本文件写 `export *`：本入口会被 Cordis 当插件装载，顶层 `name` / `inject`
 * 是插件元数据，被同名导出顶掉会让插件永远 PENDING。
 *
 * 浏览器只用得到 `shared/` 那一半，从包名本身（`exports['.']`）进；本入口只在
 * Node/Bun 侧显式写 `@zjarlin/plugin-loader/backend` 时才会被拉进来。
 */
export {
  createModuleAnchor,
  forgetModuleAnchor,
  moduleAnchorDir,
  moduleAnchorExists,
  moduleAnchorPackagePath,
  packageNameOf,
  PluginModuleNotFoundError,
  RESOLVE_HELPER_DIR,
  RESOLVE_HELPER_NAME,
  urlToDisplayPath,
  type ModuleAnchor,
  type ModuleAnchorImportOptions,
  type ModuleAnchorOptions,
  type ModuleResolve,
} from "./anchor/index.ts"

// 条目这一层是**纯 Cordis 语义**（没有一处 `node:` 导入），浏览器里的插件市场也用同一份，
// 所以它住在 `shared/`。这里再重导出一次，只为让「后端 import 本包根」时拿到完整工具集。
export {
  createPluginEntry,
  type PluginEntry,
  type PluginEntryOptions,
  type PluginEntryPhase,
  type PluginEntryUpdateResult,
} from "../shared/entry/index.ts"
