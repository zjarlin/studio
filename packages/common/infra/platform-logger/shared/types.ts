/**
 * 日志的**形状契约**：前后端共用的那一半。
 *
 * 这里只描述「一条日志是什么」，不描述「写到哪里」。两边各自实现时唯一的差别是
 * 落点（Bun 写 stdout/stderr、浏览器写 console），而级别、字段名、保留字与
 * 序列化判据必须逐字相同 —— 否则同一个 `routeKey` 在运维面板里能筛、在浏览器里
 * 拼错一个字母就变成两套查询口径。
 */

/** 日志档位。只用这四档，不要发明 `trace` / `fatal`：采集端与运维面板按这四档配置。 */
export type LogLevel = "debug" | "info" | "warn" | "error"

/** 一条日志附带的结构化字段。值可以是任意类型，落点负责归一。 */
export type LogFields = Readonly<Record<string, unknown>>

/**
 * 日志出口契约。
 *
 * `fields` 可选：只有 `message` 的日志在浏览器里更好读，在服务器上也一样
 * （`route-log` 那种「已经分好 message 与 fields」的调用方继续传 fields）。
 */
export interface Logger {
  debug(message: string, fields?: LogFields): void
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
}

/**
 * 落盘 / 上报之后的一条日志：固定字段 + 调用方的结构化字段**平铺**在同一层。
 *
 * 平铺是有意的：启动与访问日志都按 `routeKey` / `status` / `errorKind` 这些键过滤，
 * 再套一层 `fields` 会让每个采集规则都要多写一段路径。
 */
export interface LogRecord {
  readonly at: string
  readonly level: LogLevel
  readonly message: string
  readonly [field: string]: unknown
}
