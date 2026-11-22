import { catalog } from 'virtual:page-catalog'
import { createDefaultMenus } from '@ui-kit/features/navigation/defaults.mjs'
/* eslint-disable @typescript-eslint/no-explicit-any */
// 兼容被直接提取的上游请求方法；调用方可显式提供返回类型。
import { ElMessage } from 'element-plus'
import { appConfig } from '@ui-kit/host/config'
import { createDemoTransport } from '@ui-kit/features/system-demo/model.mjs'
import { resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_NETWORK_FETCH } from '../../../shared/http.ts'
import { createRequestClient, type RequestClient, type RequestOptions } from './transport.mjs'

import {
  getRefreshToken,
  getSessionState,
  getVisitTenantId,
  invalidateSession,
  sessionRevision,
  updateSessionTokens
} from '@zjarlin/system-auth/session'
import { createSessionRefresher } from '@ui-kit/features/account/refresh.mjs'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
export { sessionStorageKey } from '@zjarlin/system-auth/session'

/**
 * 请求客户端**首次用到时才建**，不能在模块求值期建。
 *
 * 本模块被 import 时宿主还没绑定 `HOST_CONFIG`，`appConfig` 仍是包内默认值
 * （没有 `dataMode` / 只有默认 `apiBase`）。那时建 client 会直接
 * `createRequestClient` 抛「dataMode 必须为 demo 或 api」，而且是 import 阶段抛，
 * 整个应用起不来；即使不抛，`apiBase` 与演示存储的 `appId` 也会被固化成默认命名空间。
 * 改成惰性单例后，读到的是注入后的宿主对象；配置签名变化时会自动重建。
 */
/**
 * 「网络那一跳」：**每次调用都重新解析**，不缓存。
 *
 * 这是本模块与「前后端不分离」之间**唯一**的接缝。策略（演示数据路由、401 无感
 * 刷新、错误文案、菜单变更事件、`apiBase` 拼接）在下面一行不改；换掉的只是把
 * `(url, init)` 变成 `Response` 的那一步 —— 分离部署时是浏览器 `fetch`，
 * 单机不分离时是本页内存里的 `LegacyHttpApplication.handleRequest`。
 *
 * 为什么不做成构造期参数：容器绑定晚于本模块求值（`provide` 阶段才
 * `bindInstance`），在求值期取一次会固化成 `undefined` → 静默回落到 `fetch`，
 * 症状正是「开关开了，Network 里照样有 XHR」。也不缓存解析结果：宿主可以在启动后
 * 替换这一跳（重新登录换 apiBase、预览态换内存桩），缓存等于把那一次替换吞掉。
 */
const fetcher = (input: string, init: RequestInit): Promise<Response> =>
  (resolveService(HOST_NETWORK_FETCH) ?? globalThis.fetch)(input, init)

const createClient = () =>
  createRequestClient({
    // 端口类型允许宿主扩展自定义模式（`AppConfigLike.dataMode`），但传输层只认这两种；
    // 未知值保持原有的「建 client 即报错」行为，不要在这里静默降级成 api。
    mode: appConfig.dataMode as 'demo' | 'api',
    apiBase: appConfig.apiBase,
    session: () => ({ ...getSessionState(), visitTenantId: getVisitTenantId() }),
    refreshSession: createSessionRefresher({
      apiBase: appConfig.apiBase,
      getRefreshToken,
      // 刷新令牌也必须走同一跳：否则「不分离」时它会成为唯一还在发 HTTP 的调用点，
      // 而它只在 401 之后触发，验收时极易漏过。
      fetcher,
      onRefreshed: (accessToken, refreshToken) => updateSessionTokens(accessToken, refreshToken)
    }),
    fetcher,
    demo: createDemoTransport({
      menus: createDefaultMenus(catalog),
      storage: localStorage,
      storageKey: `${appConfig.appId}:system-demo:v1`
    })
  })

let client: RequestClient | undefined
let clientSignature: string | undefined

/** 配置中心更新 apiBase 或 dataMode 后，下一次请求自动切换传输客户端。 */
const getClient = (): RequestClient => {
  const signature = JSON.stringify({
    appId: appConfig.appId,
    apiBase: appConfig.apiBase,
    dataMode: appConfig.dataMode,
  })
  if (client === undefined || clientSignature !== signature) {
    client = createClient()
    clientSignature = signature
  }
  return client
}

const invoke = async <T>(method: keyof RequestClient, options: RequestOptions): Promise<T> => {
  const requestSession = sessionRevision.value
  try {
    const result = (await getClient()[method](options)) as T
    if (
      ['post', 'put', 'delete'].includes(method) &&
      options.url.startsWith('/system/menu/') &&
      options.url !== '/system/menu/metadata/sync'
    ) {
      window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
    }
    return result
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error
    }
    const failure = error as { status?: number; code?: number | string }
    if (
      requestSession === sessionRevision.value &&
      (failure.status === 401 || Number(failure.code) === 401)
    )
      invalidateSession()
    ElMessage.error(error instanceof Error ? error.message : '请求失败，请重试。')
    throw error
  }
}

const request = {
  get: <T = any>(options: RequestOptions) => invoke<T>('get', options),
  post: <T = any>(options: RequestOptions) => invoke<T>('post', options),
  postOriginal: <T = any>(options: RequestOptions) => invoke<T>('postOriginal', options),
  put: <T = any>(options: RequestOptions) => invoke<T>('put', options),
  delete: <T = any>(options: RequestOptions) => invoke<T>('delete', options),
  download: (options: RequestOptions) => invoke<Blob>('download', options),
  upload: <T = any>(options: RequestOptions) => invoke<T>('upload', options)
}

export default request
