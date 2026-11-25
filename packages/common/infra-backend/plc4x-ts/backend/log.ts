/** 日志级别。只用这四档，不要发明 `trace`/`fatal`。 */
export type PlcLogLevel = "debug" | "info" | "warn" | "error"

/**
 * 驱动侧日志出口。
 *
 * 用函数而不是 `console`：Cordis 插件在宿主里跑，日志要能落到宿主的 logger；
 * 单测里则换成收集器断言「断线后重连过一次」。
 */
export type PlcLogger = (
  level: PlcLogLevel,
  message: string,
  detail?: Readonly<Record<string, unknown>>,
) => void

export const silentLogger: PlcLogger = () => {}
