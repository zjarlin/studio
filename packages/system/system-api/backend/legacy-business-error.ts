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
 * 往里加一个「任意码」的 kind 会让 `trpcCodeOfKind()` 这类穷尽映射失去意义，
 * 而且这些码只在旧 `/admin-api/**` 协议里有意义 —— tRPC 那一侧不认。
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

/** Kotlin `BaseException` 的 `code`：32 位有符号整数。 */
export class LegacyBusinessError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'LegacyBusinessError'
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
