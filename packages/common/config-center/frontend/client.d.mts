export const DEFAULT_TIMEOUT_MS: number
export interface RuntimeConfigurationFetchResult {
  value: unknown
  ok: boolean
  error?: unknown
  /** 平台包络里的业务码（只有拿到了 JSON 包络时才有）。 */
  code?: number
}
export interface EnvelopeResult {
  ok: boolean
  value?: unknown
  error?: Error
  code?: number
}
export function readEnvelope(body: unknown): EnvelopeResult
/**
 * 「网络那一跳」。收窄成 `(string, RequestInit)` 而不是 `typeof fetch`：
 * 全部调用点传的都是拼好的字符串 url，写成 `typeof fetch` 会连
 * `fetch.preconnect` 这类静态方法一起要求宿主伪造，而本仓一次都没调用过。
 */
export type NetworkFetch = (input: string, init: RequestInit) => Promise<Response>
export function fetchRuntimeConfiguration(options: {
  url: string
  method?: string
  timeoutMs?: number
  fetcher?: NetworkFetch
}): Promise<RuntimeConfigurationFetchResult>
