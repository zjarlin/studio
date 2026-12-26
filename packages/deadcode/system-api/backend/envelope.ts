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
 *
 * ## 为什么这里必须自己写 `content-length`
 *
 * 不写的时候，`GET` 的长度由运行时按真实字节算出、`HEAD` 的长度却是 **`0`** ——
 * 因为适配器（`legacy-app.ts`）按 Ktor `AutoHeadResponse` 的形状把正文丢掉再
 * 造一个 `body: null` 的响应，而那一步之后**没东西知道原来的长度了**。
 * 实测（真 `Bun.serve` + 裸 socket 看线上字节）：
 *
 * | 请求 | JVM | 本仓（修前） |
 * | --- | --- | --- |
 * | `GET  /system/dept/list` | `200` `Content-Length: 6165` | `200` `Content-Length: 6165` |
 * | `HEAD /system/dept/list` | `200` `Content-Length: 6165` | `200` `Content-Length: 0` |
 *
 * 这不是「少一个头」：JDK 的 `HttpURLConnection`、Go 的 `http.Client` 与浏览器
 * 的预检都在 HEAD 上用这个头判断资源大小，`0` 会被读成「这是个空资源」。
 *
 * ## 为什么是这一层而不是适配器统一算
 *
 * 适配器拿到的 `Response` 可能挂着**无限流**（两条 SSE：`upload-progress/stream`
 * 与装配的事件流），对着它 `arrayBuffer()` 会永久挂住 —— 而流式端点恰恰是
 * 「没有长度」的那一类（JVM 上 `HEAD` 给 `content-length: 0`，本仓修前也给 `0`，
 * 两边本来就一致）。判「这个体能不能先量长度」在适配器里只能靠猜，
 * 在生产者这里却是已知的：JSON 正文就是手里这个字符串。
 *
 * 量得准是**必要**的：`GET` 上运行时会把不匹配的值改成真值（实测 `content-length: 3`
 * 配 11 字节正文，线上仍是 `Content-Length: 11`），所以写错在 `GET` 上看不出来；
 * 而 `HEAD` 上运行时**照抄**这个值，写错就直接对外说错数。
 */
export function jsonResponse<T>(value: T, status = 200): Response {
  const responseHeaders = new Headers()
  responseHeaders.set('content-type', 'application/json; charset=utf-8')
  const text = JSON.stringify(value)
  // `TextEncoder` 而不是 `text.length`：信封里几乎每条都带中文文案，
  // 而 `length` 数的是 UTF-16 码元（`"中"` 是 1），字节数是 3。
  responseHeaders.set('content-length', String(new TextEncoder().encode(text).byteLength))
  return new Response(text, { status, headers: responseHeaders })
}
