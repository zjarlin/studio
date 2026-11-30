import type { LegacyEnvelope } from '../shared/index.ts'

/**
 * 构造旧管理端成功信封。
 *
 * **键序是契约的一部分**：JVM `CommonResult` 的序列化顺序是 `code → msg → data`，
 * 182 实测响应体逐字是 `{"code":0,"msg":"","data":0}`（`Content-Length: 28`）。
 * 前端按 JSON 解析，本身不在意顺序；但迁移判据是「同一请求两端（JVM / TS）同结果」，
 * 而这一层是逐字对拍的，键序不一致会让每一条对拍都掉进「仅信封键序」这个偏差桶里，
 * 掩盖掉真正的 `data` 分叉。改动前是 `code, data, msg`，顺序反了。
 */
export function successEnvelope<T>(data: T): LegacyEnvelope<T> {
  return {
    code: 0,
    msg: '',
    data,
  }
}

/**
 * 构造旧管理端失败信封。
 *
 * 键序同 {@link successEnvelope}：`code → msg → data`，失败时 `data` 恒为 `null`
 * （JVM `CommonResult.error(...)` 的 `data` 字段就是 `null`，不是缺省键）。
 */
export function failureEnvelope(
  code: LegacyEnvelope<unknown>['code'],
  message: string,
): LegacyEnvelope<never> {
  return {
    code,
    msg: message,
    data: null,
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
