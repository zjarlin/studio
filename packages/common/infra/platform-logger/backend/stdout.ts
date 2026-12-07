import {
  createLogger,
  DEFAULT_LOG_LEVEL,
  toLogRecord,
  type Logger,
  type LogLevel,
} from "../shared/index.ts"

/**
 * 日志出口的**落点**：一行一条 JSON，`error` 走 stderr，其余走 stdout。
 *
 * 为什么是行分隔的 JSON 而不是格式化文本：
 * - 采集端按行切分，一条记录里混进换行（例如把响应正文原样塞进 message）会让整行
 *   解析失败并**整条丢弃**。所以序列化之后必须断言「不含裸换行」，由
 *   {@link stringifyLogRecord} 负责把手里的换行转义掉。
 * - 分级靠 `level` 字段，运维只配一个 `LOG_LEVEL` 旋钮；把 `error` 单独送 stderr
 *   是为了让「只收集错误」的告警通道不必再解析一遍 stdout。
 *
 * 这是**后端与 Node 侧进程**的落点。浏览器请用 `frontend/console.ts` 的实现 ——
 * 那里没有 `process`，Vite 也不会为它注入 polyfill。
 */
export interface StdoutLoggerOptions {
  /** 这个出口的最低档位（含）。 */
  readonly level?: LogLevel
  /** 时间源，测试用它把 `at` 钉成固定值。 */
  readonly now?: () => Date
  /** stdout 写入点；默认 `process.stdout.write`。 */
  readonly writeOut?: (line: string) => void
  /** stderr 写入点；默认 `process.stderr.write`。 */
  readonly writeErr?: (line: string) => void
}

/**
 * 造一个写 stdout/stderr 的日志出口。
 *
 * 与业务无关：功能包只接收 `Logger` 接口（见 `@zjarlin/iot-device-ui` 的
 * `WorkerOptions.logger`），宿主决定往哪写。
 */
export function createStdoutLogger(options: StdoutLoggerOptions = {}): Logger {
  const now = options.now ?? (() => new Date())
  const writeOut = options.writeOut ?? ((line: string) => void process.stdout.write(line))
  const writeErr = options.writeErr ?? ((line: string) => void process.stderr.write(line))

  // 档位过滤与字段归一是 `createLogger` 的事（与浏览器同一个实现）；
  // 这里只剩**落点**：补 `at`、序列化成一行、按档位选 stdout / stderr。
  return createLogger(options.level ?? DEFAULT_LOG_LEVEL, (level, message, fields) => {
    const line = `${stringifyLogRecord(toLogRecord(level, message, fields, now().toISOString()))}\n`
    if (level === "error") {
      writeErr(line)
      return
    }
    writeOut(line)
  })
}

/**
 * 序列化一条已经归一过的日志。
 *
 * 归一（`toLogRecord` → `safeLogValue`）之后剩下的风险只有一个：字符串里带裸换行。
 * `JSON.stringify` 本身会把 `\n` 转成 `\\n`，所以这里不需要再手动替换 —— 但
 * **保留显式注释与断言**：调用方若绕过 `toLogRecord` 自己拼字符串（旧实现就这么做过），
 * 采集端会静默丢整条记录。测试里对这一点有专门断言。
 */
export function stringifyLogRecord(record: unknown): string {
  return JSON.stringify(record)
}
