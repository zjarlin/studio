/**
 * 旧协议的**业务码错误**（Kotlin `BusinessException`）。
 *
 * 它与平台的四类错误（`validation` / `authentication` / `authorization` / `notFound`
 * → HTTP 400/401/403/404）是**两个不同的维度**：
 *
 * | | HTTP 状态 | `body.code` | 谁读它 |
 * | --- | --- | --- | --- |
 * | 平台错误 | 对应码 | 同 HTTP 码 | Axios 拦截器判 401 跳登录 |
 * | 业务码错误 | **恒 200** | `1002002xxx` 这种 | 页面按具体码分支 |
 *
 * 182 实测：`PUT /system/role/update` 打超管角色回
 * `http=200 {"code":1002002005,"msg":"超级管理员角色不允许修改"}`。
 * 前端 `RoleForm` 要靠这个码判断「该提示超级管理员不可改」而不是「服务端崩了」；
 * 如果把它降成平台错误的 400/500，前端只剩一句通用文案。
 *
 * ## 为什么不塞进 `platformError`
 *
 * `PlatformErrorKind` 是**闭集**（`PLATFORM_ERROR_STATUS` 决定 HTTP 码），
 * 往里加一个「任意码」的 kind 会让 `kind → status` 的穷尽映射失去意义，
 * 而且这些码只在旧 `/admin-api/**` 协议里有意义 —— 它们不是平台语义。
 * 所以业务码只活在适配层：{@link LegacyBusinessError} 由
 * `LegacyHttpApplication.errorResponse()` 单独分支处理。
 *
 * ## 为什么不用 `Error` + 自定义字段
 *
 * 用了 `instanceof` 判定。跨包 `instanceof` 在 ESM 下可靠（同一个类对象），
 * 而「长着 `code` 字段的普通 Error」会把任何第三方库抛出的带 `code` 的错误
 * 误判成业务码（`pg` 的 `error.code = '23505'` 就是这么一回事，那会被塞进
 * `body.code` 变成 `23505`）。
 */

/**
 * 跨包认「业务码错误」的标记。
 *
 * 与 `@zjarlin/platform-http/backend` 的 `ROUTE_BUSINESS_CODE` 是**同一个符号**
 * （`Symbol.for("zjarlin.platform-http.business-code")`）。为什么需要它：
 *
 * Elysia 只回 `Response`，错误对象必然被序列化。功能包的路由在
 * `platform-http` 的 `onError` 里被拦下时，`LegacyBusinessError` 的
 * `instanceof` 身份已经在**跨包边界**上失效了 —— 若只靠 `instanceof`，
 * `1002002005` 会被归一成 500「服务器内部错误」，前端就再也分不出
 * 「超管不可改」和「服务崩了」（实测：`PUT /system/role/update {id:1}`）。
 *
 * 所以错误对象上同时打这个符号，两层各自用自己的判据认它：
 * - `platform-http` 的 `onError`：符号 → 序列化进载荷的 `businessCode`；
 * - 本包的 `errorResponse`：适配器重建时按符号还原成 `LegacyBusinessError`。
 */
export const LEGACY_BUSINESS_CODE: unique symbol = Symbol.for(
  'zjarlin.platform-http.business-code',
)

/** Kotlin `BaseException` 的 `code`：32 位有符号整数。 */
export class LegacyBusinessError extends Error {
  /**
   * 与 {@link code} 同值，但用符号承载。
   *
   * 两个都留：`code` 是对外协议字段（`body.code`），符号是**层间标识**。
   * 合成一个字段会让「碰巧带 `code` 的第三方错误」被误判成业务码。
   */
  readonly [LEGACY_BUSINESS_CODE]: number

  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'LegacyBusinessError'
    this[LEGACY_BUSINESS_CODE] = code
  }
}

/**
 * 造一个业务码错误。
 *
 * 调用方写 `businessError(ROLE_NOT_EXISTS, '角色不存在')` —— 码与文案**都**由
 * Kotlin 常量决定，不从平台错误映射推导：这些数字在 `UserConstants.kt` 里是
 * 显式写死的（`ROLE_NOT_EXISTS = 1002002000` 等），推导不出来。
 */
export function businessError(code: number, message: string): LegacyBusinessError {
  return new LegacyBusinessError(code, message)
}

/** 判一个错误是不是业务码错误；`errorResponse` 与测试共用这一处判据。 */
export function isBusinessError(value: unknown): value is LegacyBusinessError {
  return value instanceof LegacyBusinessError
}
