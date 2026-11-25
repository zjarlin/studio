// 前端半边唯一的公开入口：宿主与功能包只从 `@zjarlin/cordis-ext/frontend` 引用，
// 不伸手进 `backend/` 或具体实现文件（跨包深路径由 feature-package-check 拦）。
// 后端契约（Container / Single / createToken / resolver）与前端生命周期插件在这里汇合，
// 避免每个调用点自己决定该引哪个文件。
export * from '../backend/index.ts'
export {
  CompiletimePlugin,
  DEFAULT_COMPILETIME_PLUGIN_CATEGORY,
  DEFAULT_COMPILETIME_PLUGIN_PUBLISHER,
  resolveCompiletimePluginOrder,
  type CompiletimePluginManifest,
  type CompiletimePluginPhase,
  type CompiletimePluginType,
  type ResolvedCompiletimePluginManifest
} from './compiletime-plugin.ts'
// 无 Cordis 宿主（独立预览 / 截图夹具 / 验收脚本 / 页面图元沙箱）的容器与解析接缝
// 只从窄入口给：`@zjarlin/cordis-ext/container`、`@zjarlin/cordis-ext/resolver`。
// 这里只留「装饰器容器」——它需要 Cordis 侧的注解收集运行时，不属于窄入口。
export { createDecoratedContainer } from './container.ts'
