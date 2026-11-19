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

/**
 * 输出 JSON 响应并固定字符集，避免浏览器按错误编码读取中文文案。
 *
 * 不收 `headers` 参数：`HeadersInit` 只在 TS 的 `lib.dom` 里声明，而本包的后端
 * 半边同时被 `system-area` 这类**只带 `lib: ESNext`** 的包引用（后端不该为了一
 * 个类型去加载 DOM 全局）。目前没有任何调用方需要追加响应头，多加一个参数只是
 * 让「谁都能塞头」变成一个迟早会与统一信封冲突的自由度。
 */
export function jsonResponse<T>(value: T, status = 200): Response {
  const responseHeaders = new Headers()
  responseHeaders.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(value), { status, headers: responseHeaders })
}
