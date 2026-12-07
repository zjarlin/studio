import type { LogLevel } from "./types.ts"

/**
 * 档位 → 数值。数字只用于比较，不对外暴露（`LOG_LEVEL` 仍只认四个名字）。
 *
 * 顺序固定为 debug < info < warn < error：`LOG_LEVEL=warn` 时 `debug` / `info`
 * 一律不产出，`warn` / `error` 照常。前后端必须用同一张表 —— 一边按字符串比较、
 * 另一边按数值比较，会在 `error` 档上产生两种结论。
 */
export const LOG_LEVEL_VALUE: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

/**
 * 这条日志在当前档位下是否产出。
 *
 * 只写一个 `<` 比较而不是让调用方各自判断：调用点写反方向（`>`）时不会报错，
 * 症状是「调高日志级别后反而更吵」。
 */
export function isLevelEnabled(level: LogLevel, threshold: LogLevel): boolean {
  return LOG_LEVEL_VALUE[level] >= LOG_LEVEL_VALUE[threshold]
}
