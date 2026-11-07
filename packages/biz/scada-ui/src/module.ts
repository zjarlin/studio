// 可安装的组态画布模块：页面由 pages.ts + v-meta 提供，宿主只需注入 HTTP、身份与项目上下文。
// 第三方框架（v-meta、pageCatalog 或自建路由）只要把 pages 注册为路由，就能打开同一套画布页面。
import { configureCanvasModule, type CanvasModuleHost } from './api/http'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from '../../../common/canvas-kernel/src/plugin/industrial-symbols.mjs'
import type { CanvasPlugin } from '../../../common/canvas-kernel/src/plugin/types.d.mts'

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
 * - 传 host 时同时把 HTTP、身份、项目上下文接到模块内，之后页面即可直接使用。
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

export { configureCanvasModule, canvasRequest, canvasApiBase } from './api/http'
export { createAssetViewStore } from './workspace/asset-client'
export { configureCanvasWorkspace } from './workspace/capabilities'
export type { CanvasWorkspaceCapabilities } from './workspace/capabilities'
export type { CanvasRequest, CanvasRequestOptions, CanvasModuleHost } from './api/http'
export type { CanvasIdentity } from './host/identity'
export type { CanvasProjectContext } from './host/project-context'
export { messages as scadaMessages } from './i18n/messages'
