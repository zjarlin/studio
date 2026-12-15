// 画面存储端口：画布页面只依赖这一组操作，不关心宿主把画面存在哪里。
//
// - 桌面端 / 浏览器资产网关通过 `window.iotPlatformDesktop` 提供实现；
// - 纯浏览器宿主（没有 sidecar）注入 `createAssetViewStore(request)`，直接读写
//   `/iot/scada-asset/*`；
// - 其他宿主（例如 Rust 后端）只要实现同一组方法，就能复用同一套页面。
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { ScadaResource, VariableReading } from '@zjarlin/scada-evaluator/assets.mjs'
export type { ScadaResource, VariableReading }

export type ScadaResourceInput = Omit<ScadaResource, 'id' | 'revision'> & {
    id?: string
    expectedRevision: string
}

export interface ScadaEndpoint {
    id: 'screen'
    origin: string
    route: string
    basePath?: string
}

export interface ScadaProjectState {
    endpoint: ScadaEndpoint
}

export interface ScadaView {
    assetId?: string
    id: string
    name: string
    width: number
    height: number
    editor: 'drawing' | 'unsupported'
    revision: string
}

export interface ScadaViewTemplate {
    name: string
    source?: string
    editor: ScadaView['editor']
}

export interface ScadaViewState {
    assets?: ScadaResource[]
    values?: VariableReading[]
    errors?: string[]
    views: ScadaView[]
    startViewId?: string
    viewId?: string
    /** 工程内窗口模板（白皮书 §5.7.9 窗口复用）。 */
    templates?: ScadaViewTemplate[]
    document?: DrawingScene
    /** 画面随图纸一起保存的 3D 场景（工业 DSL），没有 3D 预览时为 undefined。 */
    industrialScene?: IndustrialScene
    /**
     * 图元 → 设备族的自定义映射（只存与默认值不同的项）。
     * 与 3D 场景一起保存在画面资产里，重新打开时回填，避免每次转换都要重挑设备族。
     */
    industrialMapping?: Record<string, string>
    /**
     * 工作台分栏目录树（`layout.explorer`）。
     *
     * 目录只是组织方式，不是资产：它跟着租户布局落库，里面只存资产 `code` 引用。
     * 形状由 `workspace/explorer-tree.mjs` 解释，存储层原样透传。
     */
    explorer?: unknown
    revision?: string
}

export type ScadaViewAction =
    | 'list'
    | 'read-drawing'
    | 'save-drawing'
    | 'create'
    | 'rename'
    | 'duplicate'
    | 'delete'
    | 'startup'
    | 'list-templates'
    | 'save-template'
    | 'delete-template'
    | 'assets'
    | 'save-asset'
    | 'delete-asset'
    | 'restore-screen'
    | 'save-explorer'
    | 'runtime'

export interface ScadaViewsInput {
    action: ScadaViewAction
    id?: string
    name?: string
    template?: string
    document?: DrawingScene
    /**
     * 随图纸一起落库的 3D 场景。**省略该字段表示保留服务端已有场景**，
     * 显式传 null 才会清空；避免没有打开 3D 预览的宿主把已保存的场景抹掉。
     */
    industrialScene?: IndustrialScene | null
    /** 同上三态：省略=保留、对象=覆盖、null=清空。 */
    industrialMapping?: Record<string, string> | null
    expectedRevision?: string
    content?: Record<string, unknown>
    resource?: ScadaResourceInput
    /** 仅 `save-explorer`：整棵分栏目录树，原样写入 `layout.explorer`。 */
    explorer?: unknown
}

export interface ScadaSessionIdentity {
    accessToken: string
    tenantId: string
}

/** 画面存储端口：桌面 IPC、浏览器网关与纯 HTTP 适配器实现同一份协议。 */
export interface CanvasViewStore {
    setSession(identity: ScadaSessionIdentity | null): Promise<{ connected: boolean }>
    scadaProjects(input: { action: 'list' }): Promise<ScadaProjectState>
    scadaViews(input: ScadaViewsInput): Promise<ScadaViewState>
}

declare global {
    interface Window {
        iotPlatformDesktop?: CanvasViewStore
    }
}

let injected: CanvasViewStore | null = null

/** 宿主通过 `createCanvasModule({ views })` 或直接调用它注入自己的画面存储。 */
export function configureScadaViewStore(store: CanvasViewStore | null): void {
    injected = store
}

export function injectedScadaViewStore(): CanvasViewStore | null {
    return injected
}
