import { createLogger, DEFAULT_LOG_LEVEL, type Logger, type LogLevel } from "../shared/index.ts"

/**
 * 浏览器侧的落点：往 `console` 打，按档位过滤。
 *
 * 与 `backend/stdout.ts` 共用同一份契约（`shared/`），差别只有三处：
 *
 * 1. **落点**：浏览器只有 `console`，没有 `process.stdout`。Vite 的 `define` 只
 *    把 `process.env` 置空（见宿主 `vite.config.ts` 的 `browserProcessDefine`），
 *    裸 `process` 在产物里是 `ReferenceError` —— 所以后端实现**不能**被前端 import。
 * 2. **字段**：`console` 已经能展开对象，不必自己 `JSON.stringify`。传对象给
 *    DevTools 比传一行 JSON 有用得多（可展开、可复制、可看原型链）。
 * 3. **不做时间戳**：浏览器控制台每一行自带时刻，再塞一个 `at` 只会让人以为那是
 *    服务端时间。`at` 是**采集端**的排序键，只有 NDJSON 落点需要。
 *
 * 归一仍然走 `shared/fields.ts`：保留字（`at` / `level` / `message`）照样剔除、
 * `undefined` 照样丢弃、`BigInt` / 循环引用 / `Error` 照样安全展开 —— 同一个
 * `logger.warn(msg, fields)` 在两端看到的字段集合必须一致。
 *
 * 三个档位对应 `console.debug` / `console.warn` / `console.error`；
 * `info` 用 `console.info`（Chrome 里与 `log` 同色但可单独筛掉）。
 */
export interface ConsoleLoggerOptions {
  /** 这个出口的最低档位（含）；默认 `info`。 */
  readonly level?: LogLevel
  /**
   * 日志前缀，形如 `[iot]`。
   *
   * 浏览器控制台没有采集端的字段索引，前缀就是人眼唯一的「这是哪个模块」判据。
   * 只支持纯文本：`%c` 样式会让同一份日志在 node:test 里变成一堆原始样式串。
   */
  readonly prefix?: string
  /** 输出点；默认取全局 `console`。测试用它收集断言。 */
  readonly sink?: Pick<Console, "debug" | "info" | "warn" | "error">
}

/** 造一个写 `console` 的日志出口。 */
export function createConsoleLogger(options: ConsoleLoggerOptions = {}): Logger {
  const prefix = options.prefix === undefined ? "" : `[${options.prefix}] `
  const sink = options.sink ?? console

  // 档位过滤与字段归一是 `createLogger` 的事（与服务器同一个实现）；
  // 这里只剩**落点**：加前缀、按档位调对应的 `console` 方法。
  // 字段已经过 `normalizeLogFields`，所以不会再冒出调用方传来的 `level`。
  return createLogger(options.level ?? DEFAULT_LOG_LEVEL, (level, message, fields) => {
    const text = `${prefix}${message}`
    // 字段全被剔除时只传一个参数（`console.info('x')` 而不是 `console.info('x', {})`）。
    const payload = Object.keys(fields).length === 0 ? [] : [fields]
    switch (level) {
      case "debug":
        sink.debug(text, ...payload)
        return
      case "info":
        sink.info(text, ...payload)
        return
      case "warn":
        sink.warn(text, ...payload)
        return
      case "error":
        sink.error(text, ...payload)
    }
  })
}
