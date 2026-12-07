import { errorFieldsOf } from "./fields.ts"
import type { Logger, LogFields } from "./types.ts"

/**
 * 「记一条错误日志」的语法糖：`Error` 展开成固定四件套。
 *
 * 旧实现里启动入口、独立 worker、规则调度各抄了一遍
 * `error instanceof Error ? error.name : typeof error` 这一串 —— 三份副本里
 * 只要一份漏了 `stack`，「一个 TypeError 打出来只有一个词」就会在某个进程上重现，
 * 而另外两个进程看起来正常。归一化只有一份，调用方只写 `logError(logger, '…', error)`。
 *
 * 放在 `shared/`：前后端都会 `catch` 到错误，两侧落点不同但字段必须同形。
 */
export function logError(logger: Logger, message: string, error: unknown, fields?: LogFields): void {
  logger.error(message, { ...fields, ...errorFieldsOf(error) })
}
