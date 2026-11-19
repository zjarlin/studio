import { TRPCError } from '@trpc/server'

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
 * tRPC 错误码 → 状态码的唯一映射表。
 *
 * 类型写成 `Record<TRPCError['code'], …>` 是为了让**穷尽性由编译器检查**：
 * 之前直接 `LEGACY_CODE[error.code]`，可 `LEGACY_CODE` 只有 7 个键，
 * `PARSE_ERROR` / `TIMEOUT` / `TOO_MANY_REQUESTS` 这些真实存在的码取到
 * `undefined`，再被 `?? 500` 一起变成「服务器内部错误」。后果是「请求体
 * JSON 坏了」对外表现成服务端崩溃，排查时先怀疑的是部署。
 *
 * 现在 `@trpc/server` 升版加了新码会直接编译失败，而不是静默降级。
 */
const STATUS_OF_TRPC_CODE: Readonly<Record<TRPCError['code'], LegacyStatus>> = {
  PARSE_ERROR: 400,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_SUPPORTED: 400,
  UNSUPPORTED_MEDIA_TYPE: 400,
  UNPROCESSABLE_CONTENT: 400,
  PAYLOAD_TOO_LARGE: 400,
  PRECONDITION_FAILED: 412,
  PRECONDITION_REQUIRED: 412,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 400,
  CLIENT_CLOSED_REQUEST: 400,
  // 超时与上游不可达都是「我们这边没办成」，对旧前端只能报 500；
  // 报 400 会误导用户去改请求参数。
  TIMEOUT: 500,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 500,
  BAD_GATEWAY: 500,
  SERVICE_UNAVAILABLE: 500,
  GATEWAY_TIMEOUT: 500,
}

/** 将 tRPC 与未知异常收敛到旧协议需要的状态码和文案。 */
export function normalizeError(error: unknown): NormalizedError {
  if (error instanceof TRPCError) {
    const mapped = STATUS_OF_TRPC_CODE[error.code] ?? LEGACY_STATUS.INTERNAL_SERVER_ERROR
    const code = legacyCodeOf(mapped)
    // HTTP 状态与信封 `code` 必须同一个值：旧前端两个都在读，只改一个会让
    // 「HTTP 412 / code 400」这种组合出现在日志里，而没有任何一处能解释它。
    return {
      status: code,
      code,
      message: error.message,
    }
  }
  return {
    status: LEGACY_STATUS.INTERNAL_SERVER_ERROR,
    code: LEGACY_STATUS.INTERNAL_SERVER_ERROR,
    message: '服务器内部错误',
  }
}

/** 412 不进信封：旧前端没有对应分支，按「请求不合法」处理才对得上。 */
function legacyCodeOf(status: LegacyStatus): LegacyCode {
  return status === LEGACY_STATUS.PRECONDITION_FAILED ? LEGACY_STATUS.BAD_REQUEST : status
}
