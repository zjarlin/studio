import {
    Env,
    isEnv,
    type EnvironmentKeysOf,
    type EnvironmentRegistry,
} from './config.ts'

/**
 * `Env` 的**多态实现 bean**。
 *
 * 三个来源、同一个 `Env` 契约，组合根选一个绑到 DI 的 `ENV`：
 *
 * | 实现 | 来源 | 装配点 |
 * | --- | --- | --- |
 * | {@link BunEnv} | `Bun.env` / `process.env` | `backend-ts` 生产入口、CLI、独立 worker |
 * | {@link RuntimeEnv} | 配置中心 / 覆盖文件 / 契约夹具 | `startHost({ listen: false })` 与运行期热覆盖 |
 * | {@link ViteEnv} | `import.meta.env` 的 `VITE_*` | 桌面壳 / 内嵌宿主 |
 *
 * 读取点因此只有一种写法：`env.get('JWT_SECRET')`。它不 import 任何一个工厂，
 * 也不关心值来自进程环境还是数据库。
 */

/**
 * Bun 进程环境实现：显式传入 `Bun.env`，不在工厂内部偷看全局。
 *
 * 泛型参数原样透传注册表：功能包 / 宿主各自编译时看到的是自己 import 到的 schema
 * 交集，`get()` 的键集合因此仍是字面量联合，而不是 `string`。
 */
export class BunEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>
    extends Env<TRegistry> {}

export function bunEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>(
    environment: Record<string, unknown>,
): Env<TRegistry> {
    return new BunEnv<TRegistry>(environment)
}

/** 运行期配置实现：已经是 `Env` 就原样返回（配置中心热覆盖要同一个引用）。 */
export class RuntimeEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>
    extends Env<TRegistry> {}

export function runtimeEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>(
    environment: Env<TRegistry> | Record<string, unknown>,
): Env<TRegistry> {
    return isEnv(environment) ? environment : new RuntimeEnv<TRegistry>(environment)
}

/** Vite 构建期键 → 统一 `Env` 键。只映射语义完全相同的那几个。 */
const VITE_TO_ENV = {
    VITE_APP_ID: 'APP_ID',
    VITE_APP_NAME: 'APP_NAME',
    VITE_APP_TITLE: 'APP_TITLE',
    VITE_APP_DOMAIN: 'APP_DOMAIN',
    VITE_DB_DIALECT: 'DB_DIALECT',
    VITE_API_PREFIX: 'API_PREFIX',
    VITE_OPENAPI_DOCS_ENABLED: 'OPENAPI_DOCS_ENABLED',
} as const satisfies Readonly<Record<string, EnvironmentKeysOf>>

/**
 * Vite 实现：把 `import.meta.env` 里有值的 `VITE_*` 覆盖到 `base` 上。
 *
 * `base` 必须是一份能提供其余键的 `Env`（桌面壳从宿主持久化配置 / runtime-config
 * 构造）。本实现**不会**为缺失的键填默认值：`base` 缺什么，读取点仍然抛什么。
 * 它也不编造数据库口令之类的服务端秘密 —— Vite 变量是公开的。
 */
export class ViteEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>
    extends Env<TRegistry> {
    constructor(source: Record<string, unknown>, base: Env<TRegistry>) {
        const overrides: Record<string, unknown> = {}
        for (const [viteKey, envKey] of Object.entries(VITE_TO_ENV)) {
            const value = source[viteKey]
            if (value !== undefined && value !== '') overrides[envKey] = value
        }
        super({ ...base.source(), ...overrides })
    }
}

export function viteEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>(
    source: Record<string, unknown>,
    base: Env<TRegistry>,
): Env<TRegistry> {
    return new ViteEnv<TRegistry>(source, base)
}
