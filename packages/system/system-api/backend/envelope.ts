import type { LegacyEnvelope } from '../shared/index.ts'

/** 构造旧管理端成功信封。 */
export function successEnvelope<T>(data: T): LegacyEnvelope<T> {
  return {
    code: 0,
    data,
    msg: '',
  }
}

/** 构造旧管理端失败信封。 */
export function failureEnvelope(
  code: LegacyEnvelope<unknown>['code'],
  message: string,
): LegacyEnvelope<never> {
  return {
    code,
    data: null,
    msg: message,
  }
}

/** 输出 JSON 响应并固定字符集，避免浏览器按错误编码读取中文文案。 */
export function jsonResponse<T>(value: T, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(value), { status, headers: responseHeaders })
}
