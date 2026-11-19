import { TRPCError } from '@trpc/server'

const LEGACY_CODE = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PRECONDITION_FAILED: 412,
  INTERNAL_SERVER_ERROR: 500,
} as const

export type LegacyCode = Exclude<(typeof LEGACY_CODE)[keyof typeof LEGACY_CODE], 412>

export interface NormalizedError {
  readonly status: number
  readonly code: LegacyCode
  readonly message: string
}

/** 将 tRPC 与未知异常收敛到旧协议需要的状态码和文案。 */
export function normalizeError(error: unknown): NormalizedError {
  if (error instanceof TRPCError) {
    const code = LEGACY_CODE[error.code] ?? 500
    return {
      status: code,
      code,
      message: error.message,
    }
  }
  return {
    status: 500,
    code: 500,
    message: '服务器内部错误',
  }
}
