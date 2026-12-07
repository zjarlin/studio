/**
 * 日志契约 + **唯一的实现**（前后端共用）。
 *
 * 这一半没有 `process`、没有 `console`、没有任何 Node 内置依赖，所以浏览器与
 * Bun 都能直接 import。它同时持有「一条日志是怎么产生的」：
 * `createLogger(level, sink)` 做判档、字段归一与分派；两个落点只实现 sink：
 *
 * | 半边 | 落点（sink） | 额外知识 | 用途 |
 * | --- | --- | --- | --- |
 * | `backend/` | `process.stdout` / `process.stderr` | 加 `at`、序列化成一行 JSON | 后端与独立 worker 进程 |
 * | `frontend/` | `console.debug/info/warn/error` | 加前缀 | 宿主 `ui/` 与页面包 |
 *
 * 「同一套抽象」因此是结构事实：档位与字段的结论只可能由 {@link createLogger}
 * 产生，落点不拥有第二份判档表。不要在这里加 `process` / `console` 分支：那会把
 * 「浏览器有没有文件描述符」这类部署差异藏进运行期判断，产物里既看不出来也测不到。
 */
export { createLogger, DEFAULT_LOG_LEVEL, type LogSink } from "./core.ts"
export { isLevelEnabled, LOG_LEVEL_VALUE } from "./level.ts"
export {
  errorFieldsOf,
  normalizeLogFields,
  safeLogValue,
  toLogRecord,
} from "./fields.ts"
export { logError } from "./log-error.ts"
export type { Logger, LogFields, LogLevel, LogRecord } from "./types.ts"
