// 可安装的组态画布模块：页面由 pages.ts + v-meta 提供，宿主只需注入 HTTP 与身份。
// 第三方框架（v-meta、pageCatalog 或自建路由）只要把 pages 注册为路由，就能打开同一套画布页面。
import { configureCanvasModule, type CanvasModuleHost } from '@scada-host/api/http'
import { htmlScriptEngine } from '@scada-kernel/runtime/html-script-engine.mjs'
import { registerSymbolComponents } from '@scada-widgets/graphics/symbol-components.mjs'
import { PROCESS_VALUE_COMPONENTS } from '@scada-widgets/plugins/process-instruments/components.ts'
import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin/types'
import { setHtmlScriptEngine } from '@zjarlin/canvas-kernel/template/html-symbol'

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
    /**
     * 默认插件；宿主可继续追加自己的 CanvasPlugin。
     * 工业图元不在这里：它是库里的资产，由宿主（含编辑器）按 `catalog` 生成插件，
     * 体积与内容随图库修订变化，不能编译进模块清单。
     */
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
        plugins: [],
        configure: (next) => configureCanvasModule(next)
    }
}

/** 默认清单；宿主可先取清单，再按自己的登录/请求客户端调用 configure。 */
export const canvasModule = createCanvasModule()

export {
    canvasApiBase,
    canvasRequest,
    configureCanvasModule,
    fetchOpenApiDocument,
    OPENAPI_DOCS_PATH
} from '@scada-host/api/http'
export type { CanvasModuleHost, CanvasRequest, CanvasRequestOptions } from '@scada-host/api/http'
export type { CanvasIdentity } from '@scada-host/host/identity'
export { messages as scadaMessages } from '@scada-host/i18n/messages'
export { createAssetViewStore } from '@scada-host/workspace/asset-client'
export { configureCanvasWorkspace } from '@scada-host/workspace/capabilities'
export type { CanvasWorkspaceCapabilities } from '@scada-host/workspace/capabilities'

