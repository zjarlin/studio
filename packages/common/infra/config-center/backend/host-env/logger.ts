import { createStdoutLogger, type Logger } from '@zjarlin/platform-logger/backend'
import type { Env } from '../../shared/environment/config.ts'

/**
 * 宿主日志出口：**只做装配**，形状与落点都在 `@zjarlin/platform-logger`。
 *
 * 放在 config-center 而不是 platform-logger 的 `shared/`：这里唯一的知识是
 * 「后端进程的档位从 `LOG_LEVEL` 来」，而 `LOG_LEVEL` 属于
 * `shared/environment/config.ts` 的 `HostEnvironmentSchema`。平台日志包不认识应用配置键，
 * `shared/` 也不允许 import `backend/` 的 stdout sink，所以适配器由键的
 * 拥有者提供。
 *
 * 三件曾经住在宿主 `app/host/logger.ts`、现在搬走的东西（都对应过真实缺陷）：
 *
 * 1. `JSON.stringify(record)` 直接抛错 —— `BigInt` 与循环引用会把调用方带走；
 * 2. `...fields` 展开在固定键之后 —— 调用方传 `level` 就能把日志分到错档；
 * 3. 调用方自己拼 `errorName` / `errorStack` —— 三处各写一遍，漏一处就少一段栈。
 *
 * 它们现在分别是 `shared/fields.ts` 的保留字剔除、安全归一与 `errorFieldsOf`。
 * **不要**把实现搬回宿主：宿主再写一份就是「两份日志形状」的老问题。
 */
export type RuntimeLogger = Logger

/** 按注入的 `Env` 造一个写 stdout/stderr 的日志出口。缺 `LOG_LEVEL` 时 `get()` 直接抛错。 */
export function createLogger(env: Env): RuntimeLogger {
    return createStdoutLogger({ level: env.get('LOG_LEVEL') })
}
