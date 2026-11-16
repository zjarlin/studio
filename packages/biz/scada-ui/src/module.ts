// 可安装的组态画布模块：页面由 pages.ts + v-meta 提供，宿主只需注入 HTTP 与身份。
// 第三方框架（v-meta、pageCatalog 或自建路由）只要把 pages 注册为路由，就能打开同一套画布页面。
import { configureCanvasModule, type CanvasModuleHost } from '@scada-host/api/http.ts'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from '@canvas-kernel/plugin/industrial-symbols.mjs'
import type { CanvasPlugin } from '@canvas-kernel/plugin/types.d.mts'
import { setHtmlScriptEngine } from '@canvas-kernel/template/html-symbol.mjs'
import { htmlScriptEngine } from '@scada-kernel/runtime/html-script-engine.mjs'
import { registerSymbolComponents } from '@scada-widgets/graphics/symbol-components.mjs'
import { PROCESS_VALUE_COMPONENTS } from '@scada-widgets/plugins/process-instruments/index.ts'

// 图元取值脚本与 SCRIPT 资产共用同一份解释器：模块被导入即生效，
// 不需要宿主额外接线，也不给 canvas-kernel 增加业务依赖。
setHtmlScriptEngine(htmlScriptEngine)

// 组件图元：资产里只存组件键，实现由应用注册在这里。
// 新增组件图元时把实现加进这张表，编辑器「组件」页签即可自动列出。
registerSymbolComponents(PROCESS_VALUE_COMPONENTS)

export interface CanvasModuleManifest {
  id: 'scada'
  title: string
  /** 宿主页面注册入口；包内 pages.ts 已用 import.meta.glob 导出全部 v-meta 页面。 */
  pagesEntry: './pages.ts'
  /** 默认插件；宿主可继续追加自己的 CanvasPlugin。 */
  plugins: CanvasPlugin[]
  configure(host: CanvasModuleHost): void
}

/**
 * 创建/配置画布模块。
 * - 不传 host 时只拿清单（例如宿主在构建期生成菜单）；
 * - 传 host 时同时把 HTTP 与身份接到模块内，之后页面即可直接使用。
 */
export function createCanvasModule(host?: CanvasModuleHost): CanvasModuleManifest {
  if (host) configureCanvasModule(host)
  return {
    id: 'scada',
    title: '组态画布',
    pagesEntry: './pages.ts',
    plugins: [INDUSTRIAL_SYMBOLS_PLUGIN as CanvasPlugin],
    configure: (next) => configureCanvasModule(next)
  }
}

/** 默认清单；宿主可先取清单，再按自己的登录/请求客户端调用 configure。 */
export const canvasModule = createCanvasModule()

export { configureCanvasModule, canvasRequest, canvasApiBase } from '@scada-host/api/http.ts'
export { createAssetViewStore } from '@scada-host/workspace/asset-client.ts'
export { configureCanvasWorkspace } from '@scada-host/workspace/capabilities.ts'
export type { CanvasWorkspaceCapabilities } from '@scada-host/workspace/capabilities.ts'
export type { CanvasRequest, CanvasRequestOptions, CanvasModuleHost } from '@scada-host/api/http.ts'
export type { CanvasIdentity } from '@scada-host/host/identity.ts'
export { messages as scadaMessages } from '@scada-host/i18n/messages.ts'
