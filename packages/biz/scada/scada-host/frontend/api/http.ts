// 画布模块的宿主注入点：包本身不依赖宿主 axios / 认证，
// 任何框架只要能提供 get/post/put/delete 与当前身份即可安装这个模块。
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_NETWORK_FETCH, type RequestFetcher } from '@zjarlin/http/contract'
import type { Ref } from 'vue'
import type { CanvasIdentity } from '../host/identity'
import { configureCanvasIdentity } from '../host/identity'
import type { CanvasViewStore } from '../workspace/view-store'
import { configureScadaViewStore } from '../workspace/view-store'
import type { CanvasWorkspaceCapabilities } from '../workspace/capabilities'
import { configureCanvasWorkspace } from '../workspace/capabilities'

export interface CanvasRequestOptions {
  url: string
  params?: Record<string, unknown>
  data?: unknown
  headers?: Record<string, string>
  [key: string]: unknown
}

export interface CanvasRequest {
  get<T = unknown>(options: CanvasRequestOptions): Promise<T>
  post<T = unknown>(options: CanvasRequestOptions): Promise<T>
  put<T = unknown>(options: CanvasRequestOptions): Promise<T>
  delete<T = unknown>(options: CanvasRequestOptions): Promise<T>
  patch?<T = unknown>(options: CanvasRequestOptions): Promise<T>
  head?<T = unknown>(options: CanvasRequestOptions): Promise<T>
  download?(options: CanvasRequestOptions): Promise<Blob>
  upload?<T = unknown>(options: CanvasRequestOptions): Promise<T>
}

export interface CanvasModuleHost {
  /** 宿主 HTTP 客户端；模块内所有 /scada/* 与 /iot/scada-asset/* 请求都走它。 */
  request: CanvasRequest
  /** 当前登录身份；在请求发出时读取，避免启动早于登录完成。 */
  identity?: () => CanvasIdentity
  /** 宿主登录/租户版本号；变化时重建桌面会话。 */
  identityRevision?: Ref<number>
  /**
   * 画面存储适配器。桌面端/IPC 与浏览器资产网关不注入时自动可用；
   * 只有既没有 sidecar 又需要统一页面的宿主才注入（如 `createAssetViewStore()`）。
   */
  views?: CanvasViewStore
  /** 运行态 WebSocket/API 基地址；宿主应传入运行时配置的 apiBase。 */
  apiBase?: string
  /** 宿主实际具备的工作台能力；只传差异项，未声明的保持全开。 */
  workspace?: CanvasWorkspaceCapabilities
}

let client: CanvasRequest | undefined
let apiBase = ''
let host: CanvasModuleHost | undefined

/** 宿主启动时调用一次；可重复调用以热更新（例如登录状态恢复后）。 */
export function configureCanvasModule(options: CanvasModuleHost): void {
  client = options.request
  host = options
  if (options.apiBase) apiBase = options.apiBase
  if (options.identity) {
    configureCanvasIdentity({ identity: options.identity })
  }
  if (options.identityRevision) {
    configureCanvasIdentity({ revision: options.identityRevision })
  }
  if (options.views) {
    configureScadaViewStore(options.views)
  }
  if (options.workspace) {
    configureCanvasWorkspace(options.workspace)
  }
}

export function canvasRequest(): CanvasRequest {
  if (!client) {
    throw new Error('画布模块尚未配置 HTTP 客户端：宿主需调用 createCanvasModule({ request })')
  }
  return client
}

/** 运行态 WebSocket 基地址；宿主未注入时按管理端默认前缀。 */
export function canvasApiBase(): string {
  return apiBase || '/admin-api'
}

/**
 * 后端实时 OpenAPI 文档的路径（**相对** `apiBase`，不带前缀）。
 *
 * 为什么要一个常量而不是在调用点写字面量：这条路径由后端 `HostApplicationCompiletimePlugin`
 * 旁路发布（`${API_PREFIX}/studio/api/openapi/v3/api-docs`）—— 两边各写一遍，
 * 改前缀时一定只改对一处，症状是「接口库同步永远 404」，而 404 在同步摘要里
 * 长得像「后端没有这个功能」。
 *
 * 与 `backend-ts/tests/contracts/api-docs.test.ts` 是同一条契约的两端。
 */
export const OPENAPI_DOCS_PATH = '/studio/api/openapi/v3/api-docs'

export function canvasHost(): CanvasModuleHost | undefined {
  return host
}

/**
 * 拉后端实时 OpenAPI 文档。
 *
 * ## 为什么**不能**用 `canvasRequest().get(OPENAPI_DOCS_PATH)`
 *
 * 那条端点是**裸 JSON**（`plugins.ts` 的注释写着「不套信封」），而 `canvasRequest()`
 * 拿到的是宿主**策略层**（`@zjarlin/http` → `ui-kit/config/axios/transport.mjs`），
 * 它对每个响应都要求 `{code,data,msg}`：拿不到 `code` 键就抛
 * `API 响应缺少业务状态码 code。`（`transport.mjs:113` 那一句，实测见
 * `tests/openapi-docs.test.mjs`）。也就是说「按文档接线」的写法在第一个请求上就失败，
 * 症状是接口库点「同步后端 OpenAPI」永远弹一句缺业务状态码 —— 而那句文案会让人
 * 去查后端，实际是前端把裸文档当成信封在读。
 *
 * ## 也不放宽策略层
 *
 * 给 `transport.mjs` 加一个「没有 code 就原样返回」的分支，等于让**所有**业务端点
 * 都接受裸响应：那条判据正是「端点没部署 / 要登录」与「拿到了数据」的分界
 * （`readEnvelope` 的注释解释过 `{"code":401,...}` 也是 HTTP 200），放宽之后
 * 一次 401 会变成一份「看起来像数据的错误体」。
 *
 * ## 所以走**物理那一跳**
 *
 * `HOST_NETWORK_FETCH`（`@zjarlin/http/contract`）是「(url, init) → Response」的端口，
 * 配置中心读运行期配置时走的就是它（`config-center/frontend/app-config/client.mjs` 的注释）。
 * 这里只多两件事：拼 `apiBase`、带 `Accept: application/json`。
 *
 * **不带令牌与租户头**：文档契约不鉴权（后端旁路在鉴权之前），而带上去会让
 * 「同步失败」多出「令牌过期」这个无关原因；也让这条读取路径不需要碰
 * `canvasIdentity()`，与 `scan` 里那些要求身份的端点分开。
 */
export async function fetchOpenApiDocument(): Promise<unknown> {
  const fetcher = getServiceOptional<RequestFetcher>(HOST_NETWORK_FETCH) ?? globalThis.fetch
  const base = canvasApiBase().replace(/\/+$/, '')
  const response = await fetcher(`${base}${OPENAPI_DOCS_PATH}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    // 路由表随装配变化：缓存会让「刚加的端点同步不出来」看起来像后端没装那个包。
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`后端 OpenAPI 文档不可用（HTTP ${response.status}）：${base}${OPENAPI_DOCS_PATH}`)
  }
  return response.json()
}
