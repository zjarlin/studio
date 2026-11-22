/**
 * 旧管理端信封用得到的 `code` 取值。
 *
 * 与 `LegacyEnvelope.code` 逐字对应：Axios 拦截器只认这几个数，
 * 塞一个别的（例如 422）等于给前端一种它没处理过的分支。
 */
const LEGACY_STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PRECONDITION_FAILED: 412,
  INTERNAL_SERVER_ERROR: 500,
} as const

type LegacyStatus = (typeof LEGACY_STATUS)[keyof typeof LEGACY_STATUS]

/** 信封里真实出现的码；412 只用于内部判定，写进信封一律降级成 400。 */
export type LegacyCode = Exclude<LegacyStatus, 412>

export interface NormalizedError {
  readonly status: number
  readonly code: LegacyCode
  readonly message: string
}

/**
 * 未知异常 → 旧协议信封。
 *
 * **这里只兜底，不判错误类型**：语义错误（`platformError`）与业务码错误
 * （`LegacyBusinessError`）在 `LegacyHttpApplication.errorResponse()` 里更早分支，
 * 走到本函数的只剩「谁也不认识」的异常。
 *
 * 这里曾经有一张「协议错误码 → 旧信封码」的映射表。仓库里只剩 REST 一条协议后，
 * 没有任何代码会抛出协议级错误码，那张表连同它的依赖一并去掉 —— 保留它会让
 * 「错误码穷尽性」看起来还在被维护，实际永远跑不到。
 *
 * 未知异常一律 500 + 固定文案：**不要**把 `error.message` 透给前端，
 * `pg` / `fs` 的异常里带连接串、绝对路径与 SQL 片段。
 */
export function normalizeError(_error: unknown): NormalizedError {
  return {
    status: LEGACY_STATUS.INTERNAL_SERVER_ERROR,
    code: LEGACY_STATUS.INTERNAL_SERVER_ERROR,
    message: '服务器内部错误',
  }
}
