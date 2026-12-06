/**
 * 预览历史的错误映射。
 *
 * 只映射**业务语义**（400 / 404），存储异常原样冒出去 —— 宿主把未捕获异常记成
 * 500 并在日志里留位置（与 `memory` 包同一口径：`storage` 分支对外只说一句，
 * 具体原因进日志）。硬造成 `platformError('validation')` 等于把「数据库连不上」
 * 说成「你参数写错了」。
 */
import { platformError, type PlatformErrorLike } from '@zjarlin/platform-http/shared'

export function inputError(message: string): PlatformErrorLike {
  return platformError('validation', message)
}

export function missingRecord(message = '预览历史不存在或已过期'): PlatformErrorLike {
  return platformError('notFound', message)
}

/** 判一个错误是不是 `platformError()` 造的（跨包安全：只看形状）。 */
export function isPreviewFailure(value: unknown): value is PlatformErrorLike {
  if (!(value instanceof Error)) return false
  const kind = (value as { kind?: unknown }).kind
  return typeof kind === 'string'
}
