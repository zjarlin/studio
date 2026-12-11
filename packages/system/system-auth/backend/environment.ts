import { z } from 'zod'
import {
    EnvironmentBooleanSchema,
    EnvironmentPositiveIntegerSchema,
    registerEnvironment,
    type EnvironmentDerivation,
} from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/system-auth` 自己的环境键。
 *
 * ## 为什么在本包，而不是 config-center
 *
 * `JWT_SECRET` / `JWT_ISSUER` / 令牌有效期是**认证领域的知识**：只有本包知道
 * 哪个值必须 ≥ 32 字节、哪些键是「天数优先于秒数」的派生输入、哪个键只能由
 * 启动环境设置。把这些登记在 `@zjarlin/config-center` 等于让「加一个功能包」
 * 变成「改平台包」，而配置中心并不认识任何业务语义。
 *
 * ## 两个动作，同一个文件
 *
 * 1. {@link registerEnvironment}（运行期）：模块求值期把 schema 放进注册表，
 *    `Env.get()` 据此校验、报缺键。宿主 import 本包的后端半边就自动注册，
 *    **不维护包名清单**。
 * 2. `declare module`（编译期）：把 schema 类型合进 `EnvironmentRegistry`，
 *    `env.get('JWT_SECRET')` 因此有补全与精确类型。这是 TypeScript 的声明合并，
 *    没有代码生成器。
 *
 * ## 没有默认值
 *
 * schema 里没有任何 `.default()`：`JWT_SECRET` 缺了就在读取点抛
 * 「缺少配置 JWT_SECRET」。可选键用 `.optional()` 表达「允许未配置」，
 * 语义由读取点自己决定（例如 `ADMIN_USERNAME` 缺席时按认证领域的
 * `DEFAULT_ADMIN_USERNAME` 找管理员行，那不是配置兜底，而是业务规则）。
 */

const NonEmptyString = z.string().trim().min(1)

/** 天数 → 秒数；非法值直接报错，不静默回落。 */
function secondsOfDays(key: string, value: unknown): number {
    const parsed = EnvironmentPositiveIntegerSchema.safeParse(value)
    if (!parsed.success) {
        throw new Error(`${key} 必须是正整数：${String(value)}`)
    }
    return parsed.data * 86_400
}

export const AuthEnvironmentSchema = z.object({
    // ── 令牌 ───────────────────────────────────────────────────────────────
    /** JWT 签名密钥；Kotlin/JVM 侧同样按 ≥ 32 字节校验。 */
    JWT_SECRET: z.string().min(32),
    JWT_ISSUER: NonEmptyString,
    JWT_AUDIENCE: NonEmptyString,
    /**
     * 登录有效期，**按天**。这是给人改的那个旋钮（`.env` 里的
     * `JWT_ACCESS_TOKEN_DAYS`）；签发侧只认秒，由下面的派生规则换算。
     *
     * 可选：只给了历史键 `JWT_ACCESS_TOKEN_SECONDS` 的部署仍然工作。
     * 两者都没给时由派生键报「缺少配置」。
     */
    JWT_ACCESS_TOKEN_DAYS: EnvironmentPositiveIntegerSchema.optional(),
    JWT_REFRESH_TOKEN_DAYS: EnvironmentPositiveIntegerSchema.optional(),
    /** 秒级值：派生结果；`system-auth` 与 JWT 签发只认秒。 */
    JWT_ACCESS_TOKEN_SECONDS: EnvironmentPositiveIntegerSchema,
    JWT_REFRESH_TOKEN_SECONDS: EnvironmentPositiveIntegerSchema,

    /**
     * 旧 JVM 引擎的校验开关。TS 宿主不读它们（认证链只认 `JWT_*`），
     * 因此 optional —— 保留是为了配置中心里的存量键有补全，而不是让单机包
     * 为两个没人读的开关拒绝启动。
     */
    TOKEN_VALIDATION: EnvironmentBooleanSchema.optional(),
    REST_PERMISSION_VALIDATION: EnvironmentBooleanSchema.optional(),

    // ── 管理员 ─────────────────────────────────────────────────────────────
    /**
     * 管理员初始密码：**只在管理员仍是历史公开种子时**由启动门禁使用。
     *
     * 认证领域规则：是否允许继续启动、口令长度与公开种子黑名单（6–72 UTF-8 字节）
     * 都只有本包知道，所以它登记在这里而不是宿主 schema。
     * 启动期键：配置中心不得热覆盖它 —— 改这一行等于改「下一次启动用什么口令把
     * 公开种子换掉」，不是运行期可调参数。
     */
    ADMIN_BOOTSTRAP_PASSWORD: z.string().optional(),
    /**
     * 应急登录密码（跳过库里的口令校验）。
     *
     * **启动期键**：配置中心不得热覆盖它 —— 那等于让「谁能在库里写一行配置」
     * 变成「谁能拿到管理员会话」，而配置中心的写权限通常比部署环境宽。
     * 见 `registerEnvironment(..., { startupOnly })`。
     */
    ADMIN_LOGIN_PASSWORD_OVERRIDE: z.string().optional(),
    /** 内置管理员的登录名；缺席时按 `DEFAULT_ADMIN_USERNAME` 找行（认证领域规则）。 */
    ADMIN_USERNAME: z.string().optional(),
})

/**
 * 令牌有效期：天数与秒数同时存在时**天数优先**。
 *
 * `overridesExplicit: true` 是这条规则的唯一声明处：只要天数键存在，派生值就盖过
 * 显式给的秒数。`Env` 读取点不需要知道「哪个键优先」，改优先级只改这一个文件。
 */
function daysToSeconds(dayKey: string): EnvironmentDerivation {
    return {
        from: [dayKey],
        value: (source) => source[dayKey] === undefined
            ? undefined
            : secondsOfDays(dayKey, source[dayKey]),
        overridesExplicit: true,
    }
}

registerEnvironment('@zjarlin/system-auth', AuthEnvironmentSchema, {
    derived: {
        JWT_ACCESS_TOKEN_SECONDS: daysToSeconds('JWT_ACCESS_TOKEN_DAYS'),
        JWT_REFRESH_TOKEN_SECONDS: daysToSeconds('JWT_REFRESH_TOKEN_DAYS'),
    },
    startupOnly: ['ADMIN_BOOTSTRAP_PASSWORD', 'ADMIN_LOGIN_PASSWORD_OVERRIDE'],
})

declare module '@zjarlin/config-center/shared/registration' {
    interface EnvironmentRegistry {
        readonly '@zjarlin/system-auth': typeof AuthEnvironmentSchema
    }
}
