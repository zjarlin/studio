// 纯 HTTP 的画面存储适配器：只依赖 `/iot/scada-asset/*` 与业务项目接口。
//
// 桌面端用 IPC、iot-platform Web 端用资产网关；两者都不存在的宿主
// （例如直接部署 JVM 的浏览器管理端）注入这个适配器即可复用同一套画布页面，
// 不需要再跑一份 Node sidecar，也不需要在前端复制第二份页面。
import { canvasRequest } from '../api/http'
import { canvasProjectContext } from '../host/project-context'
import { canvasIdentity } from '../host/identity'
import { emptyScene, type DrawingScene } from '../graphics/scene.mjs'
import type { ScadaResource } from '../runtime/assets.mjs'
import type {
  CanvasViewStore,
  ScadaImportState,
  ScadaProject,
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

interface ProjectSummary {
  id: string
  name: string
}

type ScreenContent = Record<string, unknown> & {
  id?: string
  name?: string
  profile?: { width?: number; height?: number }
  scadaDrawing?: DrawingScene
}

const emptyLayout = () => ({ start: '', navigation: { mode: 'over', type: 'inline', items: [] } })

const drawingOf = (asset: ScadaResource): DrawingScene | undefined => {
  const content = asset.content as ScreenContent
  return content?.scadaDrawing
}

type DashboardContent = Record<string, unknown> & {
  canvas?: { width?: number; height?: number }
}

const dashboardOf = (asset: ScadaResource): DashboardContent | undefined =>
  asset.kind === 'DASHBOARD' ? (asset.content as DashboardContent) : undefined

const toView = (asset: ScadaResource, revision: string): ScadaView => {
  const content = asset.content as ScreenContent
  const dashboard = dashboardOf(asset)
  if (dashboard) {
    return {
      assetId: asset.id,
      id: asset.code,
      name: asset.name,
      width: Number(dashboard.canvas?.width) || 1920,
      height: Number(dashboard.canvas?.height) || 1080,
      editor: 'dashboard',
      revision: asset.revision || revision
    }
  }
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

const contentAssets = (assets: ScadaResource[]) =>
  assets.filter(
    (asset) => (asset.kind === 'SCREEN' && Boolean(drawingOf(asset))) || Boolean(dashboardOf(asset))
  )

function viewState(state: ScadaAssetStateResponse, viewId?: string): ScadaViewState {
  // 大屏也是画面：导航树与画面选择共用一份列表，只是编辑器不同。
  const views = contentAssets(state.assets).map((asset) => toView(asset, state.revision))
  const start = String((state.layout as { start?: unknown })?.start ?? '')
  return {
    assets: state.assets,
    views,
    startViewId: views.some((view) => view.id === start) ? start : '',
    ...(viewId ? { viewId } : {}),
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

/** 把图纸写回画面内容，并同步画布尺寸；其余字段（图元、变量绑定等）原样保留。 */
function withDrawing(asset: ScadaResource, document: DrawingScene, name?: string): ScreenContent {
  const content = clone(asset.content as ScreenContent)
  const scene = clone(document)
  content.id = asset.code
  content.name = name ?? asset.name
  content.type = 'drawing'
  content.profile = { ...(content.profile ?? {}), width: scene.width, height: scene.height }
  content.scadaDrawing = scene
  return content
}

/**
 * 创建画面存储适配器。
 *
 * - 所有请求走宿主注入的 `request`（`createCanvasModule`）；
 * - 画面以 `kind=SCREEN` 的资产落库，每次写入都用项目状态修订做乐观锁；
 * - 模板、导入和运行态直接复用 `/iot/scada-asset/*`，不另开写入通道。
 */
export function createAssetViewStore(): CanvasViewStore {
  const request = () => canvasRequest()
  const projectId = () => canvasProjectContext().id
  let queue: Promise<unknown> = Promise.resolve()

  /** 同一浏览器的写操作串行，跨窗口并发仍由服务端修订保护。 */
  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = queue.catch(() => undefined).then(operation)
    queue = next.catch(() => undefined)
    return next
  }

  const readState = (id = projectId()) =>
    request().get<ScadaAssetStateResponse>({
      url: '/iot/scada-asset/state',
      params: { projectId: id }
    })

  const saveDrawings = (
    id: string,
    expectedRevision: string,
    views: ScreenContent[],
    layout: Record<string, unknown>
  ) =>
    request().put<ScadaAssetStateResponse>({
      url: '/iot/scada-asset/drawings',
      params: { projectId: id },
      data: { expectedRevision, views, layout }
    })

  const writeViews = async (
    id: string,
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
    return saveDrawings(id, state.revision, payload, layout)
  }

  /**
   * 可访问项目列表优先用宿主注入的上下文，避免同一份 `/iot/project/accessible` 被拉三次；
   * 宿主没注入列表（只注入了 id）时才自己取一次。
   */
  async function accessibleProjects(): Promise<ProjectSummary[]> {
    const injected = canvasProjectContext().projects
    if (injected?.length) return injected.map((project) => ({ ...project }))
    const projects = await request().get<ProjectSummary[]>({ url: '/iot/project/accessible' })
    return Array.isArray(projects) ? projects : []
  }

  async function listProjects(inputId?: string): Promise<ScadaProjectState> {
    const projects = await accessibleProjects()
    const list: ScadaProject[] = projects.map((project) => ({
      id: String(project.id),
      name: project.name
    }))
    const context = projectId()
    const activeId =
      [inputId, context, list[0]?.id].find((id) => id && list.some((item) => item.id === id)) ??
      String(inputId ?? context ?? '')
    return {
      activeId,
      projects: list,
      endpoint: {
        id: 'screen',
        origin: globalThis.location?.origin ?? '',
        route: '/scada/screen',
        basePath: '/scada/screen/'
      }
    }
  }

  async function operate(input: ScadaViewsInput): Promise<ScadaImportState> {
    const { projectId: id, action } = input
    switch (action) {
      case 'list': {
        return viewState(await readState(id))
      }
      case 'list-templates':
      case 'delete-template':
      case 'save-template': {
        // 纯 HTTP 宿主没有按工程隔离的模板目录；页面会隐藏模板入口。
        return { ...viewState(await readState(id)), templates: [] }
      }
      case 'read-drawing': {
        const state = await readState(id)
        const asset = screenAssets(state.assets).find((item) => item.code === input.id)
        if (!asset) throw new Error('画面不存在')
        const document = drawingOf(asset)
        if (!document) throw new Error('画面缺少图纸文档')
        return { ...viewState(state, asset.code), document: clone(document), revision: state.revision }
      }
      case 'save-drawing': {
        return serialize(async () => {
          const state = await readState(id)
          const asset = screenAssets(state.assets).find((item) => item.code === input.id)
          if (!asset) throw new Error('画面不存在')
          if (!input.document) throw new Error('画面缺少图纸文档')
          const next = await saveDrawings(
            id,
            state.revision,
            screenAssets(state.assets).map((item) =>
              item.code === asset.code
                ? withDrawing(item, input.document as DrawingScene, input.name)
                : (clone(item.content as ScreenContent) as ScreenContent)
            ),
            state.layout
          )
          const saved = screenAssets(next.assets).find((item) => item.code === asset.code)
          return {
            ...viewState(next, asset.code),
            document: saved ? clone(drawingOf(saved) as DrawingScene) : clone(input.document),
            revision: next.revision
          }
        })
      }
      case 'create': {
        return serialize(async () => {
          const state = await readState(id)
          const name = (input.name ?? '').trim() || '未命名画面'
          const existing = viewState(state)
          const candidate = existing.views.find(
            (view) => view.name.toLowerCase() === name.toLowerCase()
          )
          if (candidate) throw new Error('画面名称已存在')
          const viewId = newViewId()
          const next = await saveDrawings(
            id,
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
          const state = await readState(id)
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
          return viewState(await writeViews(id, state, views), asset.code)
        })
      }
      case 'duplicate': {
        return serialize(async () => {
          const state = await readState(id)
          const asset = screenAssets(state.assets).find((item) => item.code === input.id)
          if (!asset) throw new Error('画面不存在')
          const views = viewState(state).views
          const viewId = newViewId()
          const name = duplicateName(asset.name, views)
          const content = { ...(clone(asset.content as ScreenContent) as ScreenContent), id: viewId, name }
          const next = await saveDrawings(
            id,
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
          const state = await readState(id)
          const asset = screenAssets(state.assets).find((item) => item.code === input.id)
          if (!asset) throw new Error('画面不存在')
          const next = await request().post<ScadaAssetStateResponse>({
            url: '/iot/scada-asset/delete-resource',
            params: { projectId: id },
            data: { id: asset.id, expectedRevision: asset.revision }
          })
          return viewState(next)
        })
      }
      case 'startup': {
        return serialize(async () => {
          const state = await readState(id)
          const views = viewState(state).views
          if (!views.some((view) => view.id === input.id && view.editor === 'drawing')) {
            throw new Error('画面不存在')
          }
          const layout = { ...(state.layout ?? emptyLayout()), start: input.id }
          return viewState(await writeViews(id, state, views, layout), input.id)
        })
      }
      case 'assets': {
        return viewState(await readState(id))
      }
      case 'save-asset': {
        if (!input.resource) throw new Error('资产内容不能为空')
        const next = await request().put<ScadaAssetStateResponse>({
          url: '/iot/scada-asset/resource',
          params: { projectId: id },
          data: input.resource
        })
        return viewState(next, input.resource.code)
      }
      case 'delete-asset': {
        const state = await readState(id)
        const asset = state.assets.find(
          (item) => item.id === input.id || item.code === input.id
        )
        if (!asset) throw new Error('资产不存在')
        const next = await request().post<ScadaAssetStateResponse>({
          url: '/iot/scada-asset/delete-resource',
          params: { projectId: id },
          data: { id: asset.id, expectedRevision: asset.revision }
        })
        return viewState(next)
      }
      case 'restore-screen': {
        const state = await readState(id)
        const asset = screenAssets(state.assets).find((item) => item.code === input.id)
        if (!asset || !input.content) throw new Error('画面不存在')
        const next = await request().put<ScadaAssetStateResponse>({
          url: '/iot/scada-asset/drawings',
          params: { projectId: id },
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
        const runtime = await request().get<{ values?: unknown[]; errors?: string[] }>({
          url: '/iot/scada-asset/runtime',
          params: { projectId: id }
        })
        return {
          views: [],
          values: (runtime.values ?? []) as ScadaViewState['values'],
          errors: runtime.errors ?? []
        }
      }
      case 'list-import-sources': {
        const projects = await accessibleProjects()
        return {
          ...viewState(await readState(id)),
          sources: projects
            .filter((project) => String(project.id) !== String(id))
            .map((project) => ({ id: String(project.id), name: project.name })),
          catalog: [
            { id: 'views', label: '画面' },
            { id: 'variables', label: '变量' },
            { id: 'functions', label: '函数' },
            { id: 'scripts', label: '脚本' },
            { id: 'flows', label: '流程' },
            { id: 'dashboards', label: '大屏' },
            { id: 'symbols', label: '项目图库' },
            { id: 'controls', label: '控制逻辑' }
          ]
        }
      }
      case 'preview-import': {
        const preview = await request().post<Omit<ScadaImportState, 'views'>>({
          url: '/iot/scada-asset/import-preview',
          params: { projectId: id },
          data: importPayload(input)
        })
        return { ...preview, views: [] }
      }
      case 'import': {
        const result = await request().post<Omit<ScadaImportState, 'views'>>({
          url: '/iot/scada-asset/import',
          params: { projectId: id },
          data: importPayload(input)
        })
        return { ...result, ...viewState(await readState(id)) }
      }
      default:
        throw new Error(`不支持的画面操作：${String(action)}`)
    }
  }

  return {
    async setSession(identity: ScadaSessionIdentity | null) {
      const id = identity?.projectId || projectId()
      const token = identity?.accessToken || canvasIdentity().accessToken
      return { connected: Boolean(id && token) }
    },
    scadaProjects(input) {
      return listProjects(input.id)
    },
    scadaViews(input) {
      return operate(input)
    }
  }
}

function importPayload(input: ScadaViewsInput) {
  return {
    sourceProjectId: input.sourceProjectId ?? '',
    modules: input.modules ?? [],
    reuseIds: input.reuseIds ?? [],
    bindings: input.bindings ?? [],
    sourceRevision: input.sourceRevision,
    expectedRevision: input.expectedRevision
  }
}
