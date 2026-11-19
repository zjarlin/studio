import type { FlywayErrorCode, FlywayErrorContext } from './types.ts'

// 迁移兼容层的统一错误，保留版本、描述和期望/实际值。
export class FlywayError extends Error {
  readonly code: FlywayErrorCode
  readonly version: string | null
  readonly description: string | null
  readonly expected: unknown
  readonly actual: unknown

  constructor(code: FlywayErrorCode, message: string, context: FlywayErrorContext = {}) {
    super(message)
    this.name = 'FlywayError'
    this.code = code
    this.version = context.version ?? null
    this.description = context.description ?? null
    this.expected = context.expected
    this.actual = context.actual
  }
}
