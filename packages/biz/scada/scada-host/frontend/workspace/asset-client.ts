// 纯 HTTP 的画面存储适配器：只依赖 `/iot/scada-asset/*`。
//
// 桌面端用 IPC、iot-platform Web 端用资产网关；两者都不存在的宿主
// （例如直接部署 JVM 的浏览器管理端）注入这个适配器即可复用同一套画布页面，
// 不需要再跑一份 Node sidecar，也不需要在前端复制第二份页面。
//
// 租户隔离由请求头 `tenant-id` / `visit-tenant-id` 承担，适配器自己不再处理任何
// 「项目」维度（业务项目已退役，租户是唯一隔离维度）。
import { emptyScene, type DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import type { RequestClient } from '@zjarlin/http/contract'
import { canvasIdentity } from '../host/identity'
import { withDrawingContent, withoutScreenLayout } from './screen-content.mjs'
import type {
    CanvasViewStore,
    ScadaProjectState,
    ScadaSessionIdentity,
    ScadaView,
    ScadaViewState,
    ScadaViewsInput
} from './view-store'

interface ScadaAssetStateResponse {
    initialized: boolean
    revision: string
    assets: ScadaResource[]
    layout: Record<string, unknown>
}

type ScreenContent = Record<string, unknown> & {
    id?: string
    name?: string
    profile?: { width?: number; height?: number }
    scadaDrawing?: DrawingScene
    /**
     * 随图纸一起落库的 3D 场景（工业 DSL）。与 `scadaDrawing` 平级，
     * 不塞进图纸文档内部：图纸的校验/版本/运行态只认 2D 结构，
     * 3D 是同一画面的另一个呈现，两者各自演进、互不改写。
     */
    industrialScene?: IndustrialScene
    /** 图元 → 设备族的自定义映射，只存与默认值不同的项。 */
    industrialMapping?: Record<string, string>
}

const emptyLayout = () => ({ start: '', navigation: { mode: 'over', type: 'inline', items: [] } })

const drawingOf = (asset: ScadaResource): DrawingScene | undefined => {
    const content = asset.content as ScreenContent
    return content?.scadaDrawing
}

const industrialOf = (asset: ScadaResource): IndustrialScene | undefined => {
    const content = asset.content as ScreenContent
    return content?.industrialScene
}

const mappingOf = (asset: ScadaResource): Record<string, string> | undefined => {
    const content = asset.content as ScreenContent
    const mapping = content?.industrialMapping
    return mapping && Object.keys(mapping).length ? mapping : undefined
}

const toView = (asset: ScadaResource, revision: string): ScadaView => {
    const content = asset.content as ScreenContent
    return {
        assetId: asset.id,
        id: asset.code,
        name: asset.name,
        width: Number(content?.profile?.width) || 1440,
        height: Number(content?.profile?.height) || 900,
        editor: drawingOf(asset) ? 'drawing' : 'unsupported',
        revision
    }
}

const screenAssets = (assets: ScadaResource[]) =>
    assets.filter((asset) => asset.kind === 'SCREEN' && Boolean(drawingOf(asset)))

function viewState(state: ScadaAssetStateResponse, viewId?: string): ScadaViewState {
    // 画面统一使用图纸编辑器，旧大屏资产仍保留在 assets 中供导出。
    const views = screenAssets(state.assets).map((asset) => toView(asset, state.revision))
    const layout = (state.layout ?? {}) as { start?: unknown; explorer?: unknown }
    const start = String(layout.start ?? '')
    return {
        assets: state.assets,
        views,
        startViewId: views.some((view) => view.id === start) ? start : '',
        ...(viewId ? { viewId } : {}),
        // 目录树是宿主布局的一部分：形状由前端解释，存储层只保证原样往返。
        ...(layout.explorer === undefined ? {} : { explorer: layout.explorer }),
        templates: []
    }
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function duplicateName(name: string, views: ScadaView[]): string {
    const base = `${name} 副本`
    let candidate = base
    let index = 2
    while (views.some((view) => view.name.toLowerCase() === candidate.toLowerCase())) {
        candidate = `${base} ${index++}`
    }
    return candidate
}

function newViewId(): string {
    const uuid =
        globalThis.crypto?.randomUUID?.() ??
        `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`
    return `v_${uuid}`
}

function blankContent(id: string, name: string): ScreenContent {
    const scene = emptyScene()
    return {
        id,
        name,
        type: 'drawing',
        profile: { width: scene.width, height: scene.height },
        items: {},
        variables: {},
        scadaDrawing: scene
    }
}

/** 首次读取资产库前补齐当前租户的页面接口声明；服务端保证只补缺失项。 */
export async function ensureDefaultScadaApis(request: RequestClient): Promise<void> {
    await request.post<ScadaAssetStateResponse>({
        url: '/iot/scada-asset/default-apis'
    })
}

/**
 * 创建画面存储适配器。
 *
 * - 所有请求走宿主注入的 `request`（`createCanvasModule`）；
 * - 画面以 `kind=SCREEN` 的资产落库，每次写入都用租户状态修订做乐观锁；
 * - 模板与运行态直接复用 `/iot/scada-asset/*`，不另开写入通道。
 */
export function createAssetViewStore(request: RequestClient): CanvasViewStore {
    let queue: Promise<unknown> = Promise.resolve()

    /** 同一浏览器的写操作串行，跨窗口并发仍由服务端修订保护。 */
    function serialize<T>(operation: () => Promise<T>): Promise<T> {
        const next = queue.catch(() => undefined).then(operation)
        queue = next.catch(() => undefined)
        return next
    }

    const readState = () =>
        request.get<ScadaAssetStateResponse>({ url: '/iot/scada-asset/state' })

    const saveDrawings = (
        expectedRevision: string,
        views: ScreenContent[],
        layout: Record<string, unknown>
    ) =>
        request.put<ScadaAssetStateResponse>({
            url: '/iot/scada-asset/drawings',
            data: { expectedRevision, views, layout }
        })

    const writeViews = async (
        state: ScadaAssetStateResponse,
        views: ScadaView[],
        layout: Record<string, unknown> = state.layout
    ) => {
        const byCode = new Map(screenAssets(state.assets).map((asset) => [asset.code, asset]))
        const payload = views
            .filter((view) => view.editor === 'drawing' || view.editor === 'unsupported')
            .map((view) => {
                const asset = byCode.get(view.id)
                return asset
                    ? { ...(clone(asset.content as ScreenContent) as ScreenContent), id: view.id, name: view.name }
                    : blankContent(view.id, view.name)
            })
        return saveDrawings(state.revision, payload, layout)
    }

    /** 画面存储不再有「项目」层：端点固定，租户由请求头决定。 */
    function currentProjectState(): ScadaProjectState {
        return {
            endpoint: {
                id: 'screen',
                origin: globalThis.location?.origin ?? '',
                route: '/scada/screen',
                basePath: '/scada/screen/'
            }
        }
    }

    async function operate(input: ScadaViewsInput): Promise<ScadaViewState> {
        const { action } = input
        switch (action) {
            case 'list': {
                return viewState(await readState())
            }
            case 'list-templates':
            case 'delete-template':
            case 'save-template': {
                // 纯 HTTP 宿主没有按工程隔离的模板目录；页面会隐藏模板入口。
                return { ...viewState(await readState()), templates: [] }
            }
            case 'read-drawing': {
                const state = await readState()
                const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                if (!asset) throw new Error('画面不存在')
                const document = drawingOf(asset)
                if (!document) throw new Error('画面缺少图纸文档')
                const industrial = industrialOf(asset)
                const mapping = mappingOf(asset)
                return {
                    ...viewState(state, asset.code),
                    document: clone(document),
                    ...(industrial ? { industrialScene: clone(industrial) } : {}),
                    ...(mapping ? { industrialMapping: clone(mapping) } : {}),
                    revision: state.revision
                }
            }
            case 'save-drawing': {
                return serialize(async () => {
                    const state = await readState()
                    const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                    if (!asset) throw new Error('画面不存在')
                    if (!input.document) throw new Error('画面缺少图纸文档')
                    const next = await saveDrawings(
                        state.revision,
                        screenAssets(state.assets).map((item) =>
                            item.code === asset.code
                                ? (withDrawingContent(item.content, input.document as DrawingScene, {
                                    name: input.name,
                                    industrialScene: input.industrialScene,
                                    industrialMapping: input.industrialMapping
                                }) as ScreenContent)
                                : (clone(item.content as ScreenContent) as ScreenContent)
                        ),
                        state.layout
                    )
                    const saved = screenAssets(next.assets).find((item) => item.code === asset.code)
                    const industrial = saved ? industrialOf(saved) : input.industrialScene ?? undefined
                    const mapping = saved ? mappingOf(saved) : input.industrialMapping ?? undefined
                    return {
                        ...viewState(next, asset.code),
                        document: saved ? clone(drawingOf(saved) as DrawingScene) : clone(input.document),
                        ...(industrial ? { industrialScene: clone(industrial) } : {}),
                        ...(mapping ? { industrialMapping: clone(mapping) } : {}),
                        revision: next.revision
                    }
                })
            }
            case 'create': {
                return serialize(async () => {
                    const state = await readState()
                    const name = (input.name ?? '').trim() || '未命名画面'
                    const existing = viewState(state)
                    const candidate = existing.views.find(
                        (view) => view.name.toLowerCase() === name.toLowerCase()
                    )
                    if (candidate) throw new Error('画面名称已存在')
                    const viewId = newViewId()
                    const next = await saveDrawings(
                        state.revision,
                        [
                            ...screenAssets(state.assets).map(
                                (item) => clone(item.content as ScreenContent) as ScreenContent
                            ),
                            blankContent(viewId, name)
                        ],
                        state.layout
                    )
                    return viewState(next, viewId)
                })
            }
            case 'rename': {
                return serialize(async () => {
                    const state = await readState()
                    const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                    if (!asset) throw new Error('画面不存在')
                    const name = (input.name ?? '').trim()
                    if (!name) throw new Error('画面名称不能为空')
                    const views = viewState(state).views.map((view) =>
                        view.id === asset.code ? { ...view, name } : view
                    )
                    if (views.some((view) => view.id !== asset.code && view.name === name)) {
                        throw new Error('画面名称已存在')
                    }
                    return viewState(await writeViews(state, views), asset.code)
                })
            }
            case 'duplicate': {
                return serialize(async () => {
                    const state = await readState()
                    const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                    if (!asset) throw new Error('画面不存在')
                    const views = viewState(state).views
                    const viewId = newViewId()
                    const name = duplicateName(asset.name, views)
                    const content = { ...(clone(asset.content as ScreenContent) as ScreenContent), id: viewId, name }
                    const next = await saveDrawings(
                        state.revision,
                        [
                            ...screenAssets(state.assets).map(
                                (item) => clone(item.content as ScreenContent) as ScreenContent
                            ),
                            content
                        ],
                        state.layout
                    )
                    return viewState(next, viewId)
                })
            }
            case 'delete': {
                return serialize(async () => {
                    const state = await readState()
                    const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                    if (!asset) throw new Error('画面不存在')
                    // 画面删除只能走整批替换：`/delete-resource` 对 `kind=SCREEN` 按设计
                    // 返回 404「资产不存在」（它只归档非画面资产）。把剩下的画面原样交回去，
                    // 服务端会归档没交上来的那一张；布局里的悬空引用同步摘掉。
                    const views = viewState(state).views.filter((view) => view.id !== asset.code)
                    const layout = withoutScreenLayout(state.layout, asset.code)
                    return viewState(await writeViews(state, views, layout))
                })
            }
            case 'startup': {
                return serialize(async () => {
                    const state = await readState()
                    const views = viewState(state).views
                    if (!views.some((view) => view.id === input.id && view.editor === 'drawing')) {
                        throw new Error('画面不存在')
                    }
                    const layout = { ...(state.layout ?? emptyLayout()), start: input.id }
                    return viewState(await writeViews(state, views, layout), input.id)
                })
            }
            case 'save-explorer': {
                return serialize(async () => {
                    const state = await readState()
                    // 只改 layout.explorer：画面内容按现有资产原样回传，避免「保存目录」顺带改图纸。
                    const layout = { ...(state.layout ?? emptyLayout()), explorer: input.explorer ?? null }
                    return viewState(await writeViews(state, viewState(state).views, layout))
                })
            }
            case 'assets': {
                return viewState(await readState())
            }
            case 'save-asset': {
                if (!input.resource) throw new Error('资产内容不能为空')
                const next = await request.put<ScadaAssetStateResponse>({
                    url: '/iot/scada-asset/resource',
                    data: input.resource
                })
                return viewState(next, input.resource.code)
            }
            case 'delete-asset': {
                const state = await readState()
                const asset = state.assets.find(
                    (item) => item.id === input.id || item.code === input.id
                )
                if (!asset) throw new Error('资产不存在')
                const next = await request.post<ScadaAssetStateResponse>({
                    url: '/iot/scada-asset/delete-resource',
                    data: { id: asset.id, expectedRevision: asset.revision }
                })
                return viewState(next)
            }
            case 'restore-screen': {
                const state = await readState()
                const asset = screenAssets(state.assets).find((item) => item.code === input.id)
                if (!asset || !input.content) throw new Error('画面不存在')
                const next = await request.put<ScadaAssetStateResponse>({
                    url: '/iot/scada-asset/drawings',
                    data: {
                        expectedRevision: state.revision,
                        views: [
                            ...screenAssets(state.assets).map((item) =>
                                item.code === asset.code
                                    ? { ...(clone(input.content) as ScreenContent), id: asset.code, name: asset.name }
                                    : (clone(item.content as ScreenContent) as ScreenContent)
                            )
                        ],
                        layout: state.layout
                    }
                })
                return viewState(next, asset.code)
            }
            case 'runtime': {
                const runtime = await request.get<{ values?: unknown[]; errors?: string[] }>({
                    url: '/iot/scada-asset/runtime',
                })
                return {
                    views: [],
                    values: (runtime.values ?? []) as ScadaViewState['values'],
                    errors: runtime.errors ?? []
                }
            }
            default:
                throw new Error(`不支持的画面操作：${String(action)}`)
        }
    }

    return {
        async setSession(identity: ScadaSessionIdentity | null) {
            const token = identity?.accessToken || canvasIdentity().accessToken
            return { connected: Boolean(token) }
        },
        scadaProjects() {
            return Promise.resolve(currentProjectState())
        },
        scadaViews(input) {
            return operate(input)
        }
    }
}

