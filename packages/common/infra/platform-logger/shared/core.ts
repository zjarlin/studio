import { normalizeLogFields } from "./fields.ts"
import { isLevelEnabled } from "./level.ts"
import type { LogFields, LogLevel, Logger } from "./types.ts"

/**
 * 落点接口：**已经过档位过滤与字段归一**的一条日志。
 *
 * 为什么中间要留这一层，而不是让两个落点各自实现 `Logger`：
 *
 * 旧形态（`backend/stdout.ts` 与 `frontend/console.ts` 各自写一遍 `emit`）在两份
 * 实现里重复了同一段逻辑 —— 判档、调 `isLevelEnabled`、归一字段、按 level 分派。
 * 四行里任何一行在一边写错（比如用了 `>` 而不是 `>=`、或者漏了
 * `normalizeLogFields`），都**不报错**：症状是「前端调高档位反而更吵」，或者
 * 「同一个字段在运维面板里能筛、在 DevTools 里被覆盖」。两份就必然有一次会漂。
 *
 * 收成一份之后，「前后端同一套抽象」是**结构事实**：档位与字段的结论只可能由
 * `createLogger` 产生；`backend/` 与 `frontend/` 只决定 `(level, message, fields)`
 * 落到哪里（NDJSON 行 / console 调用）。
 *
 * `fields` 一定是新对象、保留字已剔除、值已可安全序列化 —— 落点可以放心把它交给
 * `JSON.stringify` 或 DevTools，不必再防御一次。
 */
export type LogSink = (level: LogLevel, message: string, fields: LogFields) => void

/** 缺省档位：与两侧工厂一致，`info`。 */
export const DEFAULT_LOG_LEVEL: LogLevel = "info"

/**
 * 前后端共用的日志实现：判档 + 归一 + 分派。**这是唯一的一份。**
 *
 * 落点只实现 {@link LogSink}：
 *
 * ```ts
 * // 后端：追加 `at`，序列化成一行 JSON
 * createLogger(level, (lvl, message, fields) => write(recordOf(lvl, message, fields, now())))
 * // 前端：加前缀，交给对应档位的 console 方法
 * createLogger(level, (lvl, message, fields) => console[lvl](`[${prefix}] ${message}`, fields))
 * ```
 *
 * 两个落点各自独有的知识只剩「目标介质与它需要的额外字段」（`at`、前缀），
 * 不再各自持有档位表与归一逻辑。
 */
export function createLogger(level: LogLevel, sink: LogSink): Logger {
  const emit = (entryLevel: LogLevel, message: string, fields: LogFields | undefined): void => {
    if (!isLevelEnabled(entryLevel, level)) return
    sink(entryLevel, message, normalizeLogFields(fields))
  }

  return {
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
  }
}
