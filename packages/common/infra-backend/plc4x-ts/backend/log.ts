/**
 * 驱动日志档位。
 *
 * 四档是**本包自己的领域端口**，不从平台日志库借类型：本包要能被单独安装、
 * 单独测试，也要能跑在没有 `@zjarlin/*` 的宿主里。宿主接自己的日志时做一层
 * 适配即可；多出 `trace` / `fatal` 会让运维的那一个档位旋钮失效，所以固定四档。
 */
export type PlcLogLevel = "debug" | "info" | "warn" | "error"

/** 日志附带的结构化明细。只读，落点负责序列化。 */
export type PlcLogFields = Readonly<Record<string, unknown>>

/**
 * 驱动侧日志出口。
 *
 * 形状是「档位 + 消息 + 结构化明细」，按**字符串档位**打日志（重连、超时都要分档），
 * 而不是在每个调用点各写一个 `logger.warn(...)`。这是领域端口，不是平台日志库的
 * 第二套实现：本包不依赖任何日志库，宿主把自己的 logger 适配成这个函数即可。
 *
 * 用函数而不是 `console`：Cordis 插件在宿主里跑，日志要能落到宿主的 logger；
 * 单测里则换成收集器断言「断线后重连过一次」。
 */
export type PlcLogger = (
  level: PlcLogLevel,
  message: string,
  detail?: PlcLogFields,
) => void
