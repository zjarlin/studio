import type { LogFields, LogLevel } from "@zjarlin/platform-logger/shared"

/**
 * 日志级别。四档名字与取值**都来自** `@zjarlin/platform-logger/shared`：
 * 这里保留别名只是为了让既有调用点（`log("warn", …)`）不必改签名，
 * 而不是第二套定义。多一个 `trace` / `fatal` 会让运维的那一个旋钮失效。
 */
export type PlcLogLevel = LogLevel

/**
 * 驱动侧日志出口。
 *
 * 形状是「档位 + 消息 + 结构化明细」，与 `@zjarlin/platform-logger` 的
 * `Logger` 不同：驱动按**字符串档位**打日志（重连、超时都要分档），
 * 而不是在每个调用点各写一个 `logger.warn(...)`。这是领域端口，不是第二套实现，
 * 所以保留函数形态；字段类型与档位取自平台契约，不要在包内另写一份。
 *
 * 用函数而不是 `console`：Cordis 插件在宿主里跑，日志要能落到宿主的 logger；
 * 单测里则换成收集器断言「断线后重连过一次」。
 */
export type PlcLogger = (
  level: PlcLogLevel,
  message: string,
  detail?: LogFields,
) => void

export const silentLogger: PlcLogger = () => {}
