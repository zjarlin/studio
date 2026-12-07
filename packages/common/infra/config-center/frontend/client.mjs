// 运行期配置的传输：一次带超时的 GET，失败不抛给调用方。
//
// 为什么吞掉错误：配置中心在最前面执行，此时页面还没有任何 UI 可以报错。
// 拿不到就用内置默认值继续把页面渲染出来 —— 品牌文案错了是小事，白屏是大事。
// 真正需要人知道的问题（例如后端 500）由宿主在开发期看 console 定位。
//
// 成功码判据（`isSuccessCode`）取自平台线协议，不在这里写 `code !== 0`：
// 这个仓库曾同时存在 `=== 0`、`[0,'0'].includes()`、`=== 200` 三种写法，
// 而 `200` 那一种会让所有成功响应被判失败。
import { isSuccessCode } from '@zjarlin/platform-http-contract/shared'

/**
 * 拆平台响应包络 `{ code, data, msg }`。
 *
 * **必须看 `code`，不能只看有没有 `data` 键**：这块平台的鉴权/未知路由失败也是
 * HTTP 200 + `{"code":401,"msg":"未登录或令牌已失效","data":null}`。只看 `data` 存在
 * 就会把「端点没部署 / 要登录」当成「远端配置拿到了」，`source` 报 `remote` 而值其实是
 * 默认值 —— 排障时最误导人的那种绿灯。
 *
 * 没有 `code` 键的对象按裸配置接受（静态 JSON / 别的宿主实现），此时整份 body 就是配置；
 * 这也顺带避开「配置里恰好有个字段叫 data」被当成包络解包。
 *
 * @param {unknown} body
 * @returns {{ ok: boolean, value?: unknown, error?: Error, code?: number }}
 */
export function readEnvelope(body) {
  if (!isPlainObject(body)) {
    return { ok: false, error: new Error('响应体不是 JSON 对象') }
  }
  if (!('code' in body)) {
    return { ok: true, value: body }
  }
  const code = Number(body.code)
  if (!isSuccessCode(body.code)) {
    const message = typeof body.msg === 'string' && body.msg.trim() ? body.msg.trim() : `平台返回 code=${body.code}`
    const error = new Error(message)
    error.platformCode = Number.isFinite(code) ? code : undefined
    return { ok: false, error, code: Number.isFinite(code) ? code : undefined }
  }
  // 成功包络但没有 data：视为空配置（返回默认值），不是错误。
  return { ok: true, value: 'data' in body ? body.data : undefined }
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** 默认超时（毫秒）。配置只影响外观与开关，不该让首屏等太久。 */
export const DEFAULT_TIMEOUT_MS = 4000

/**
 * 「网络那一跳」。
 *
 * 收窄成 `(string, RequestInit) => Promise<Response>` 而不是 `typeof fetch`：
 * 全部调用点传的都是拼好的字符串 url。写成 `typeof fetch` 会连
 * `fetch.preconnect` 这类静态方法一起要求，宿主实现（进程内那一跳）就得伪造
 * 一堆没人调用的成员 —— 而且 `typeof fetch` 还允许 `Request` 入参，
 * 那条分支本仓一次都没有用例。
 *
 * @typedef {(input: string, init: RequestInit) => Promise<Response>} NetworkFetch
 */

/**
 * 读取运行期配置。
 *
 * @param {object} options
 * @param {string} options.url 绝对地址或根相对地址（`/admin-api/system/app-config`）
 * @param {string} [options.method] 默认 GET
 * @param {number} [options.timeoutMs] 默认 `DEFAULT_TIMEOUT_MS`
 * @param {(input: string, init: RequestInit) => Promise<Response>} [options.fetcher]
 *   便于测试注入，也是宿主替换那一条网络通路（`HOST_NETWORK_FETCH`）的接缝。
 *   **缺省值是 `globalThis.fetch`，不是容器里的 `HOST_NETWORK_FETCH`**：
 *   本文件是 `.mjs`，不引入 Cordis 解析器依赖（它要能在纯 Node 用例里直接跑）；
 *   由调用方 `createConfigurationCenter` 决定传哪一份。
 * @returns {Promise<{ value: unknown, ok: boolean, error?: unknown }>}
 *   `ok: false` 表示这次没拿到可用配置（超时 / 网络错误 / 非 2xx / 响应体不是平台包络），
 *   调用方应当原样使用默认值。
 */
export async function fetchRuntimeConfiguration({
  url,
  method = 'GET',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  /** @type {NetworkFetch} */
  fetcher = globalThis.fetch
}) {
  const controller = new AbortController()
  // 只在超时上 abort；调用方取消（例如整页卸载）此刻还不存在。
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetcher(url, {
      method,
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      // 配置接口是公开且不依赖 cookie 的；带上凭据只会在跨域时触发额外预检。
      credentials: 'omit',
      cache: 'no-store'
    })
    if (!response.ok) {
      return { value: undefined, ok: false, error: new Error(`HTTP ${response.status}`) }
    }
    const body = await response.json()
    const envelope = readEnvelope(body)
    if (!envelope.ok) {
      return { value: undefined, ok: false, error: envelope.error, code: envelope.code }
    }
    return { value: envelope.value, ok: true }
  } catch (error) {
    return { value: undefined, ok: false, error }
  } finally {
    clearTimeout(timer)
  }
}
