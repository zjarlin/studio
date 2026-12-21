import { OPERATION_LOG_HEADER, OPERATION_LOG_SKIP } from '@zjarlin/plugin-sdk/backend'

/** 操作名长度上限；超长名字截断而不是整条日志丢失。 */
const ACTION_LIMIT = 160

/**
 * 读取插件标注的业务操作名，并把该响应头从返回给浏览器的响应里剥离。
 *
 * 头值是 `encodeURIComponent(操作名)`（HTTP 头只能放 ASCII）；`-` 表示插件已自行记录，
 * 壳不应重复写入。没有该头时返回 `undefined`，由壳按清单或中文兜底命名。
 */
export function operationHintOf(response: Response): { action?: string; response: Response } | undefined {
  const value = response.headers.get(OPERATION_LOG_HEADER)
  if (value === null) return undefined
  const headers = new Headers(response.headers)
  headers.delete(OPERATION_LOG_HEADER)
  const body = [204, 205, 304].includes(response.status) ? null : response.body
  const stripped = new Response(body, { status: response.status, statusText: response.statusText, headers })
  const raw = value.trim()
  if (raw === OPERATION_LOG_SKIP || raw === '') return { response: stripped }
  let action = raw
  try { action = decodeURIComponent(raw) } catch { /* 兼容直接写明文头的旧插件 */ }
  return { action: action.slice(0, ACTION_LIMIT), response: stripped }
}

/** 插件清单 `scopedActions` 里声明的操作名；只匹配精确请求，不做前缀推断。 */
export function manifestOperationName(
  actions: readonly { name: string; requests: readonly string[] }[] | undefined,
  requestKey: string,
): string | undefined {
  return actions?.find(action => action.requests.includes(requestKey))?.name
}
