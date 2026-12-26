import {
    configBoolean,
    type ConfigCenterEnvReader,
} from './runtime-config.ts'
import { z } from 'zod'
import {
    APP_ID_PATTERN,
    applicationDatabaseName,
    applicationIdOf,
    defaultSqliteLocation,
} from './identity.ts'
import type {
    EnvironmentKeysSchema,
    EnvironmentRegistry,
} from './registration.ts'
import type { Dialect } from '@zjarlin/tgm-ext/shared'

export type { EnvironmentKeysSchema, EnvironmentRegistry } from './registration.ts'

/**
 * 环境契约：**键的唯一类型来源，不是实体，也不需要代码生成**。
 *
 * ## 宿主核心键 vs 功能包键
 *
 * {@link HostEnvironmentSchema} 只登记**宿主自己**按名字读的键：应用身份、监听与
 * 路由、数据库连接、宿主租户、日志。这些键的生命周期与部署方式由宿主负责，所以
 * 它们住在这里。认证包的管理员初始密码、JWT 五项等键不在这里 —— 宿主只是把
 * `Env` 原样交给 `bootstrapConfigOf(env)` / `AuthConfig`，并不按名字读它们。
 *
 * 功能包的键（`JWT_SECRET` 属于认证、`NOTE_VAULT_KEY` 属于随心记、
 * `PLC_TIMEOUT_MS` 属于 IoT 采集……）**不在这个文件里**。每个包在自己的
 * `backend/environment.ts` 里调用 {@link registerEnvironment}，并在同一个文件里
 * 用声明合并把 schema 类型登记进 {@link EnvironmentRegistry}：
 *
 * ```ts
 * // packages/system/system-file/backend/environment.ts
 * export const SystemFileEnvironmentSchema = z.object({ STORAGE_PATH: z.string().trim().min(1).optional() })
 * registerEnvironment('@zjarlin/system-file', SystemFileEnvironmentSchema)
 * declare module '@zjarlin/config-center/shared/registration' {
 *     interface EnvironmentRegistry { readonly '@zjarlin/system-file': typeof SystemFileEnvironmentSchema }
 * }
 * ```
 *
 * 为什么两条都要写：运行期注册负责**校验**，声明合并负责**补全**。前者在模块
 * 求值期发生（与 `@Single` 同一形态），后者是 TypeScript 的编译期事实。两份都在
 * 包的同一个文件里，改一处漏另一处时编译错误会立刻出现（`env.get('NEW_KEY')`
 * 没有补全 / 类型不对），不需要代码生成器把两边对齐。
 *
 * ## 为什么是 `z.object` 而不是 interface + 生成器
 *
 * 键与类型直接由 schema 推导（`z.output`）：加一行 `KEY: z.string()`，IDE 里
 * 立刻能在 `env.get('KEY')` 补全到这个键，没有 `bun run generate`、没有
 * `env.generated.ts`、也没有第二份「常量清单」。运行时校验、类型收窄、缺键报错
 * 三件事共用同一行声明。
 *
 * ## 没有默认值
 *
 * 这里每个键都**没有** `.default()`。缺必填键时 `env.get('KEY')` 当场抛
 * 「缺少配置 KEY」；可选键用 `.optional()` 表达，读取点显式处理 `undefined`。
 * 环境文件 / 部署注入负责给值，代码不替部署做决定。
 *
 * ## 未知键
 *
 * 代码显式知道名字的键走 `env.get('KEY')`（只接受已注册的键，写错是编译错误）；
 * 运行期才知道名字的键走 `env.getDynamic('KEY')`，返回标量或 `undefined`。
 * 配置中心新增一个纯动态键仍然不需要改任何代码。
 */

const EnvironmentBoolean = z.preprocess((value) => {
    // 词表只有一份，住在 `@zjarlin/config-center/shared` 的 `configBoolean` 里：
    // 静态键与动态键（`envFlag`）必须认同一组值。功能包的 schema 通过
    // `environmentBoolean.ts` 复用同一个 schema，不各写一份 `preprocess`。
    const parsed = configBoolean(value)
    return parsed === undefined ? value : parsed
}, z.boolean())

/** 布尔环境键：`1/true/yes/on`、`0/false/no/off/空`，与 `envFlag` 同一份词表。 */
export const EnvironmentBooleanSchema = EnvironmentBoolean

/**
 * 正整数环境键（接受文本或数字）。
 *
 * 功能包 schema 复用这一个定义：`z.coerce.number().int().positive()` 各写一份，
 * 迟早会出现「这个包接受 `'0'`、那个包拒绝」的漂移。特别地 `0` 不能放过 ——
 * 它出现在 `setTimeout` / 批次大小上就是死循环或空转。
 */
export const EnvironmentPositiveIntegerSchema = z.coerce.number().int().positive()

/**
 * 本发行版**实际交付**的方言。
 *
 * 注意这与 `@zjarlin/tgm-ext/shared` 转出的 `Dialect` **不是同一个集合**：后者就是
 * 上游 `ts-grm-patches` 的完整方言联合（含 mysql / sqlserver / oracle）。这里回答的是
 * 「单机产物/服务端产物里编了哪些驱动」，所以是它的一份**真子集**，由 `z.enum`
 * 在配置入口把其余值拒掉。这里只取类型、不取运行期值：`shared/config` 会被
 * `vite.config.ts` 加载，没必要为此拖一个运行期模块进来。
 */
export const DELIVERED_DB_DIALECTS = ['postgres', 'sqlite'] as const satisfies readonly Dialect[]

/** 方言名 → 校验器。`DB_DIALECT` 与设置覆盖文件共用这一份。 */
export const DeliveredDialect = z.enum(DELIVERED_DB_DIALECTS, {
    error: (issue) =>
        `不支持的数据库方言 ${JSON.stringify(issue.input)}：本发行版只交付 `
        + `${DELIVERED_DB_DIALECTS.join(' / ')}。`
        + '其它方言（oracle / sqlserver / mysql）的驱动没有被编译进单机产物'
        + '（见 backend-ts/scripts/build-standalone.ts），换方言需要先改发行版，改环境变量不会生效。',
})

const NonEmptyString = z.string().trim().min(1)
const PortNumber = z.coerce.number().int().min(1).max(65_535)

/**
 * 宿主自己的键。这里的每一个键都由宿主代码按名字读。
 *
 * **不要**把功能包的键加进来：认证 / 存储 / 隧道 / IoT 各自在自己的
 * `backend/environment.ts` 里注册（见 `registration.ts`）。加在这里等于让
 * 「加一个功能包」必须改平台包。
 */
export const HostEnvironmentSchema = z.object({
    // ── 应用身份（由 .env 的 APP_ID / APP_NAME / APP_TITLE / APP_DOMAIN 提供）──
    APP_ID: z.string().trim().regex(APP_ID_PATTERN, 'APP_ID 只能包含字母、数字与 -_.'),
    APP_NAME: NonEmptyString,
    APP_TITLE: NonEmptyString,
    APP_DOMAIN: NonEmptyString,
    APP_VERSION: NonEmptyString,
    OPENAPI_DOCS_ENABLED: EnvironmentBoolean,

    // ── 监听与路由（部署事实）─────────────────────────────────────────────
    HOST: NonEmptyString,
    PORT: PortNumber,
    BACKEND_PORT: PortNumber.optional(),
    API_PREFIX: z.string().startsWith('/'),
    /**
     * 允许的浏览器来源，逗号分隔；空 / 不配 = 不放行任何跨域来源。
     *
     * 之所以是 optional 而不是必填的空串：Windows 进程环境**存不下空值**
     * （`$env:X = ''` 等于删除变量），单机版 `app.env` 里写 `X=` 传到后端就变成
     * 「没有这个键」。语义上「没有」与「空串」都是「未启用」，所以这里收成可缺省，
     * 读取点显式把缺省当空集合，而不写 `?? '...'` 这种默认值。
     */
    CORS_ALLOWED_ORIGINS: z.string().optional(),

    // ── 数据库连接（引导期；连接成功后才轮到配置中心）─────────────────────
    DB_DIALECT: DeliveredDialect,
    /**
     * 数据库连接覆盖文件。**必填**：由 `SQLITE_LOCATION` 所在目录派生。
     *
     * 以前读取点是 `env.get('DB_SETTINGS_FILE') ?? resolve(directory, '.database-connection.json')`，
     * 那行 `??` 就是代码替部署做的决定。现在派生规则只有一条（与 SQLite 库同目录），
     * 想换位置就显式配这个键；不配也能算出唯一确定的值，不依赖任何默认值表。
     */
    DB_SETTINGS_FILE: NonEmptyString,
    DATABASE_URL: NonEmptyString.optional(),
    DB_HOST: NonEmptyString.optional(),
    DB_PORT: PortNumber.optional(),
    // 这三项由 APP_ID **派生**，不是默认值：APP_ID 缺失时 `applicationIdOf()` 会抛错。
    // 读取点拿到的因此永远是 string，不需要 `?? './data/application.sqlite'`。
    DB_NAME: NonEmptyString,
    DB_USER: NonEmptyString,
    SQLITE_LOCATION: NonEmptyString,
    DB_PASSWORD: z.string().optional(),
    DB_SCHEMA: NonEmptyString,
    DB_MIGRATION_ENABLED: EnvironmentBoolean,
    DB_OUT_OF_ORDER: EnvironmentBoolean,
    DB_IGNORE_MISSING: EnvironmentBoolean,

    // ── 宿主租户 ───────────────────────────────────────────────────────────
    /** 租户号在 PostgreSQL 上是 `bigint`，按十进制文本保留到授权与令牌层。 */
    DEFAULT_TENANT_ID: z.string().trim().regex(/^[1-9]\d*$/, 'DEFAULT_TENANT_ID 必须是正十进制整数').optional(),

    // ── 日志 ───────────────────────────────────────────────────────────────
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']),
})

/** 宿主核心键的精确输出类型。 */
export type HostEnvironment = z.output<typeof HostEnvironmentSchema>

/** 契约允许的标量。 */
export type Scalar = string | number | boolean

/** 没有任何功能包注册时，`Env` 的键集合就是宿主核心键。 */
export type EmptyEnvironmentRegistry = Record<never, never>

type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never

/**
 * 注册表里一个功能包 schema 的输出类型。
 *
 * 用 `z.ZodType` 而不是 `z.ZodObject`：包可以给某个键套 `preprocess` / `transform`，
 * 但这些包装后的字段仍然是对象 schema 的 shape 成员；这里只需要「它的输出」。
 */
type RegistryOutputOf<TRegistry extends EnvironmentRegistry> = {
    readonly [P in keyof TRegistry]: TRegistry[P] extends z.ZodType ? z.output<TRegistry[P]> : never
}[keyof TRegistry]

type RegistryOutput<TRegistry extends EnvironmentRegistry> = [keyof TRegistry] extends [never]
    ? {}
    : UnionToIntersection<RegistryOutputOf<TRegistry>>

/**
 * 宿主核心键 ∪ 已装载功能包键。
 *
 * `TRegistry` 的成员由各包的 `declare module` 提供；作为默认值使用时，键集合就是
 * 「当前 TypeScript program 里实际 import 到的那些包」—— 这正是宿主/功能包各自
 * 编译期应当看到的集合。
 */
export type EnvironmentShape<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    HostEnvironment & RegistryOutput<TRegistry>

/** 可补全的键：仍是字面量联合，不是 `string`。 */
export type EnvironmentKeysOf<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    Extract<keyof EnvironmentShape<TRegistry>, string>

/** 某个键的精确输出类型。 */
export type EnvironmentValueOf<
    TRegistry extends EnvironmentRegistry,
    K extends EnvironmentKeysOf<TRegistry>,
> = EnvironmentShape<TRegistry>[K]

/**
 * 组合根接受的原始配置覆盖：已注册键按 schema 的输出类型**或原文文本**，
 * 动态键仍然是标量。
 *
 * 允许 `string` 是因为 `.env` / `Bun.env` / 配置中心里所有值都是文本：
 * `JWT_ACCESS_TOKEN_DAYS: '30'` 与 `: 30` 必须都能在调用点通过类型检查，
 * 再交给 `Env` 的同一个 Zod 解析器。索引签名让测试与桌面壳仍能传任意键。
 */
export type EnvironmentOverridesOf<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    Partial<{ [K in EnvironmentKeysOf<TRegistry>]: EnvironmentValueOf<TRegistry, K> | string }>
    & Readonly<Record<string, Scalar | undefined>>

/**
 * 兼容别名：早期读取点 import 的是 `EnvKey` / `EnvShape` / `EnvOverrides`。
 *
 * 新代码优先用带 `Environment` 前缀的那三个名字（它们能带泛型参数，便于按包
 * 收窄注册表）；别名保留是为了不让一次改名把所有调用点变成无关 diff。
 */
export type EnvKey<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    EnvironmentKeysOf<TRegistry>

export type EnvShape<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    EnvironmentShape<TRegistry>

export type EnvOverrides<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> =
    EnvironmentOverridesOf<TRegistry>

/** 派生函数的输入：部署实际给了什么（不是解析后的值）。 */
export type EnvironmentDerivationSource = Readonly<Record<string, unknown>>

/**
 * 一个派生键的规则。
 *
 * 派生**不是默认值**：`value()` 只在输入存在时算出结果；输入缺失时返回
 * `undefined`，由同一个 schema 报「缺少配置」。这样「部署忘了给」仍然响亮失败。
 */
export interface EnvironmentDerivation {
    /** 输入键：其中任意一个变化都要让派生缓存失效。 */
    readonly from: readonly string[]
    /** 计算派生值；输入缺失时返回 `undefined`。 */
    readonly value: (source: EnvironmentDerivationSource) => unknown
    /**
     * `true`：只要 `from` 里有任何一个键存在，派生值就覆盖显式给的派生键。
     *
     * JWT 的「天数优先于秒数」需要它；数据库路径这类派生反过来是「显式值优先」，
     * 所以默认是 `false`。
     */
    readonly overridesExplicit?: boolean
}

/** `registerEnvironment` 的可选项。 */
export interface EnvironmentRegistrationOptions {
    /** 派生键规则；派生键必须出现在本包的 schema 里。 */
    readonly derived?: Readonly<Record<string, EnvironmentDerivation>>
    /**
     * 只允许由启动环境设置、配置中心不得覆盖的键。
     *
     * 引导期事实（连库、迁移、监听）由宿主自己声明；功能包也可能有同类键
     * （例如管理员应急登录密码），这类知识不该由 config-center 记住。
     */
    readonly startupOnly?: readonly string[]
}

/** 注册表里的一项：schema 加上该包自己的派生 / 启动期策略。 */
export interface EnvironmentRegistration {
    readonly schema: EnvironmentKeysSchema
    readonly derived: Readonly<Record<string, EnvironmentDerivation>>
    readonly startupOnly: readonly string[]
}

/** 当前进程里所有已注册 schema 的合并视图（注册表变化时重建）。 */
let SCHEMA_CACHE: { readonly version: number; readonly schema: z.ZodObject<z.ZodRawShape> } | undefined

/**
 * 功能包注册表（运行期）。
 *
 * 注册是**幂等**的：同一个包名重复注册（HMR / 多入口求值）只保留最后一份，
 * 不会让 `validate()` 把同一个键校验两遍。注册顺序不影响合并结果，因为键名
 * 冲突本身是装配错误（见 {@link assertRegistration}）。
 */
const REGISTERED = new Map<string, EnvironmentRegistration>()

/** 派生表 / 启动期清单的版本号；注册一次就失效一次。 */
let REGISTRY_VERSION = 0
let DERIVATION_CACHE: { version: number; byKey: ReadonlyMap<string, EnvironmentDerivation> } | undefined

/**
 * 注册一个功能包的环境键。
 *
 * 由功能包自己的 `backend/environment.ts` 在**模块求值期**调用；包被 import
 * （宿主组合根 / `./controllers` 清单 / 包自己的 barrel）时就会执行。这与
 * `@Single` 的登记机制同一个形态：**装了包 = 注册了键**，宿主不维护包名清单。
 *
 * @throws 包名为空、派生键不在本包 schema、同一键被两个包（或与宿主核心 schema）
 *         同时声明时。静默让后者覆盖只会让一处读到错值。
 */
export function registerEnvironment(
    packageName: string,
    schema: EnvironmentKeysSchema,
    options: EnvironmentRegistrationOptions = {},
): void {
    if (packageName.trim() === '') {
        throw new Error('registerEnvironment 需要一个非空的包名，用于诊断与去重')
    }
    const derived = options.derived ?? {}
    const startupOnly = options.startupOnly ?? []
    for (const key of Object.keys(derived)) {
        if (!Object.hasOwn(schema.shape, key)) {
            throw new Error(
                `功能包 ${packageName} 声明了派生键 ${key}，但它不在该包的 schema 里：`
                + '派生键也必须能被 env.get() 读到',
            )
        }
    }
    for (const key of startupOnly) {
        if (!Object.hasOwn(schema.shape, key)) {
            throw new Error(
                `功能包 ${packageName} 把 ${key} 声明为启动期键，但它不在该包的 schema 里`,
            )
        }
    }
    assertRegistration(packageName, schema)
    REGISTERED.set(packageName, { schema, derived, startupOnly })
    REGISTRY_VERSION += 1
}

/** 已注册的包名与注册项（诊断 / 管理界面用）。 */
export function registeredEnvironments(): ReadonlyMap<string, EnvironmentRegistration> {
    return REGISTERED
}

/**
 * 同名键只能有一个声明者。
 *
 * `z.object` 的 `shape` 在合并时后者覆盖前者；如果两个包都声明 `JWT_SECRET`
 * 但校验规则不同（一个 `min(32)`、一个只是 `z.string()`），症状是「这个入口
 * 能启动、那个入口报错」—— 静默覆盖比直接失败更难查。
 *
 * 先检查再写入：注册失败不能留下半条记录（否则下一次注册会被自己的坏数据挡住）。
 */
function assertRegistration(packageName: string, schema: EnvironmentKeysSchema): void {
    const owners = new Map<string, string>()
    for (const [name, registration] of REGISTERED) {
        // 同一个包重复注册（HMR）不算冲突：它替换的是自己。
        if (name === packageName) continue
        for (const key of Object.keys(registration.schema.shape)) owners.set(key, name)
    }
    for (const key of Object.keys(schema.shape)) {
        if (Object.hasOwn(HostEnvironmentSchema.shape, key)) {
            throw new Error(
                `环境键 ${key} 已由宿主核心 schema 声明，功能包 ${packageName} 不能再注册：`
                + '请把该键留在其中一处，避免两套校验规则',
            )
        }
        const existing = owners.get(key)
        if (existing !== undefined) {
            throw new Error(
                `环境键 ${key} 同时由 ${existing} 与 ${packageName} 注册：`
                + '一个键只能有一个语义所有者',
            )
        }
    }
}

/** 合并后的 schema（缓存到最后一次注册之后的注册表快照）。 */
export function mergedSchema(): z.ZodObject<z.ZodRawShape> {
    if (SCHEMA_CACHE?.version === REGISTRY_VERSION) return SCHEMA_CACHE.schema
    const shape: Record<string, z.ZodType> = { ...HostEnvironmentSchema.shape }
    for (const registration of REGISTERED.values()) {
        for (const [key, field] of Object.entries(registration.schema.shape)) {
            shape[key] = field as z.ZodType
        }
    }
    const merged = z.object(shape)
    SCHEMA_CACHE = { version: REGISTRY_VERSION, schema: merged }
    return merged
}

function fieldOf(key: string): z.ZodType | undefined {
    return (mergedSchema().shape as Record<string, z.ZodType>)[key]
}

/**
 * 全部派生规则的合并视图。
 *
 * 宿主自己的路径派生与功能包注册的派生在同一个表里；后者覆盖同名键时不可能发生
 * （派生键在 schema 里，重复键在注册期就被拒了）。重建只在注册表变化后发生。
 */
export function derivationTable(): ReadonlyMap<string, EnvironmentDerivation> {
    if (DERIVATION_CACHE?.version === REGISTRY_VERSION) return DERIVATION_CACHE.byKey
    const byKey = new Map<string, EnvironmentDerivation>(Object.entries(HOST_DERIVATIONS))
    for (const registration of REGISTERED.values()) {
        for (const [key, derivation] of Object.entries(registration.derived)) byKey.set(key, derivation)
    }
    DERIVATION_CACHE = { version: REGISTRY_VERSION, byKey }
    return byKey
}

function formatIssues(error: z.ZodError): string {
    return error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('；')
}

/**
 * 同目录下的另一个文件名。
 *
 * 不 import `node:path`：本模块属于 `shared/`，浏览器半边也会打包它。
 * 只处理 `/` 与 `\` 两种分隔符（本仓的 SQLite 路径就是这两种形态：POSIX 与 Windows 单机包）。
 */
function siblingOf(location: string, name: string): string {
    const slash = location.lastIndexOf('/')
    const backslash = location.lastIndexOf('\\')
    const index = Math.max(slash, backslash)
    if (index < 0) return `./${name}`
    const separator = slash > backslash ? '/' : '\\'
    const directory = location.slice(0, index)
    return `${directory === '' ? separator : `${directory}${separator}`}${name}`
}

/**
 * 宿主自己的派生键。
 *
 * 这是**派生**，不是默认值：`APP_ID` 缺失时 `applicationIdOf()` 会抛错，
 * 不会退回 `application`。派生结果只进读取缓存，不写回 source —— 输入被改写时
 * （配置中心热覆盖）派生值必须重新计算，source 保持「部署实际给了什么」。
 *
 * JWT 天数 → 秒数的派生不在这里：那属于 `@zjarlin/system-auth` 的领域知识，
 * 由该包在 `registerEnvironment` 时自带 `derived` 规则。
 */
const HOST_DERIVATIONS: Readonly<Record<string, EnvironmentDerivation>> = {
    // `DB_SETTINGS_FILE` 也挂在 `APP_ID` 上：`SQLITE_LOCATION` 缺席时它从 `APP_ID`
    // 派生的 SQLite 路径再派生；只跟着 `SQLITE_LOCATION` 清缓存会让「换应用身份后
    // 覆盖文件还指向旧目录」静默发生。
    DB_NAME: {
        from: ['APP_ID'],
        value: (source) => applicationDatabaseName(applicationIdOf(appIdOf(source))),
    },
    DB_USER: {
        from: ['APP_ID'],
        value: (source) => applicationDatabaseName(applicationIdOf(appIdOf(source))),
    },
    SQLITE_LOCATION: {
        from: ['APP_ID'],
        value: (source) => defaultSqliteLocation(applicationIdOf(appIdOf(source))),
    },
    DB_SETTINGS_FILE: {
        from: ['SQLITE_LOCATION', 'APP_ID'],
        value: (source) => {
            // 覆盖文件与 SQLite 库同目录：它们是同一个部署目录里的两份「什么算这个库」。
            // 这里只做字符串拼接，不 import `node:path` —— 本文件同时被浏览器半边使用；
            // 解析基准与 `SQLITE_LOCATION` 完全一致（相对路径以进程 cwd 为准），
            // 所以派生结果不需要额外求绝对路径。
            const location = typeof source.SQLITE_LOCATION === 'string'
                ? source.SQLITE_LOCATION
                : defaultSqliteLocation(applicationIdOf(appIdOf(source)))
            return siblingOf(location, '.database-connection.json')
        },
    },
}

function appIdOf(source: EnvironmentDerivationSource): string | undefined {
    return typeof source.APP_ID === 'string' ? source.APP_ID : undefined
}

/**
 * 注入给业务代码的环境对象。
 *
 * 读取点的写法只有一种：`env.get('JWT_SECRET')`。键来自注册表合并后的
 * `EnvironmentKeysOf<TRegistry>`，IDE 直接补全，读错键名是编译错误，
 * **不需要生成任何文件**。
 *
 * `TRegistry` 是声明合并的结果。默认值 `EnvironmentRegistry` 表示「当前 program
 * 里 import 到的全部功能包」；功能包自己编译时看到的就是自己的键集合，宿主编译时
 * 看到的是它装载的那些包。
 *
 * 三种来源（Bun 进程环境 / 运行期配置中心 / Vite 构建期变量）实现同一个类契约，
 * 由组合根选择实例并绑到 DI 的 `ENV` 上；读取点不关心它从哪来。
 *
 * ## 按需解析
 *
 * `get()` 读到哪个键，就校验哪个键。契约夹具与 CLI 只提供自己用到的键也能跑；
 * 生产入口可以调 `validate()` 一次性点名全部缺键（不是某个键的特例）。
 */
export class Env<TRegistry extends EnvironmentRegistry = EnvironmentRegistry> {
    readonly #source: Record<string, unknown>
    readonly #cache = new Map<string, unknown>()
    /** 缓存建立时的注册表版本：拿到一个新注册的包之后，旧值必须按新 schema 重解析。 */
    #cacheVersion = REGISTRY_VERSION

    constructor(environment: Env<TRegistry> | Record<string, unknown>) {
        this.#source = isEnv(environment)
            ? { ...environment.source() }
            : Object.fromEntries(
                Object.entries(environment).filter(([, value]) => value !== undefined),
            )
        // `BACKEND_PORT` 是历史别名：显式给了就覆盖 `PORT`，与旧行为一致。
        if (this.#source.PORT === undefined && this.#source.BACKEND_PORT !== undefined) {
            this.#source.PORT = this.#source.BACKEND_PORT
        }
    }

    /**
     * 已知键的精确类型：`env.get('PORT')` 是 number，`env.get('DB_HOST')` 是 string | undefined。
     *
     * **只接受 {@link EnvironmentKeysOf}**：写错键名是编译错误，IDE 补全也来自这个参数类型。
     * 运行时才能知道的动态键走 {@link getDynamic}，不要给这里加 `string` 重载 ——
     * 那会让 `env.get('JWT_SECRETT')` 静默编译通过并返回 `undefined`。
     */
    get<K extends EnvironmentKeysOf<TRegistry>>(key: K): EnvironmentValueOf<TRegistry, K> {
        return this.#read(key) as EnvironmentValueOf<TRegistry, K>
    }

    /**
     * 配置中心新增的**动态键**：键名在编译期不闭合，显式收窄时写
     * `env.getDynamic<string>('SOME_KEY')`。
     *
     * 与 {@link get} 的区别只有「键名是否已知」，校验规则完全相同：schema 里登记过的键
     * 仍然按 schema 解析（必填键缺失照样抛错）；未登记的键只接受标量，缺键返回
     * `undefined` 表示「没配」。这是动态键的唯一语义，不是默认值。
     */
    getDynamic<T extends Scalar = Scalar>(key: string): T | undefined {
        return this.#read(key) as T | undefined
    }

    #read(key: string): unknown {
        if (this.#cacheVersion !== REGISTRY_VERSION) {
            // 进程里又注册了一个功能包：之前按「未登记 / 旧 schema」解析过的键要重来。
            // 典型症状是同一个 `Env` 先读了动态键、后 import 了拥有它的包，缓存里
            // 还是字符串而不是 schema 输出。
            this.#cache.clear()
            this.#cacheVersion = REGISTRY_VERSION
        }
        if (this.#cache.has(key)) return this.#cache.get(key)
        const field = fieldOf(key)
        let raw = this.#source[key]
        // 派生规则可能是「输入优先」（JWT 天数 > 秒数），也可能是「显式值优先」
        // （数据库路径）。两种都只有一处判断，不在读取点各写一遍。
        const derivation = derivationTable().get(key)
        const derivedOverrides = derivation !== undefined
            && derivation.overridesExplicit === true
            && derivation.from.some((input) => this.#source[input] !== undefined)
        if (raw === undefined || derivedOverrides) {
            const derived = derivation?.value(this.#source)
            if (derived !== undefined) raw = derived
        }
        if (field === undefined) {
            if (raw === undefined) return undefined
            if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') {
                throw new Error(`配置 ${key} 只能是字符串、数字或布尔值`)
            }
            this.#cache.set(key, raw)
            return raw
        }
        const parsed = field.safeParse(raw)
        if (!parsed.success) {
            if (raw === undefined) {
                throw new Error(`缺少配置 ${key}：代码不提供默认值，请在环境或组合根显式提供`)
            }
            throw new Error(`配置 ${key} 非法：${formatIssues(parsed.error)}`)
        }
        this.#cache.set(key, parsed.data)
        return parsed.data
    }

    /**
     * 读一个**条件必填**的键：schema 上是 optional，但当前模式（例如 postgres）
     * 必须提供。缺了当场抛错，不回退到代码里的默认值。
     *
     * 典型用法：`env.require('DB_HOST')` —— 有 `DATABASE_URL` 时不必读它，
     * 用拆字段连接时就必须有。
     */
    require<K extends EnvironmentKeysOf<TRegistry>>(key: K): NonNullable<EnvironmentValueOf<TRegistry, K>> {
        const value = this.get(key)
        if (value === undefined) {
            throw new Error(`缺少配置 ${key}：代码不提供默认值，请在环境或组合根显式提供`)
        }
        return value as NonNullable<EnvironmentValueOf<TRegistry, K>>
    }

    /** 写一个键（配置中心热覆盖 / 覆盖文件）。下一次 `get()` 重新校验。 */
    set(key: string, value: unknown): void {
        if (value === undefined) {
            delete this.#source[key]
        } else {
            this.#source[key] = value
        }
        this.#invalidate(key)
    }

    /**
     * 批量赋值：配置中心覆盖用；保持同一个 `Env` 引用，所有持有者立即可见。
     *
     * 赋值后立刻逐个读一遍：配置中心写坏了静态键（例如把秒数写成 `soon`）要在
     * 启动阶段就报错，而不是等到某条业务路径上变成 `NaN`。
     */
    assign(values: Readonly<Record<string, unknown>>): void {
        const keys = Object.keys(values)
        for (const key of keys) this.set(key, values[key])
        for (const key of keys) this.#read(key)
    }

    /** 删除一个键（方言切换时要清掉不适用的连接参数）。 */
    delete(key: string): void {
        delete this.#source[key]
        this.#invalidate(key)
    }

    /**
     * 清掉某个键的缓存，并连带清掉由它派生的键。
     *
     * 派生值会写回 source 并缓存；如果只清输入键，先读秒数再改天数会让旧秒数
     * 一直命中缓存。配置中心热改之后，已注入的读取点必须看到新值。
     */
    #invalidate(key: string): void {
        this.#cache.delete(key)
        for (const [derivedKey, derivation] of derivationTable()) {
            if (derivation.from.includes(key)) this.#cache.delete(derivedKey)
        }
    }

    /** 键是否存在（含静态骨架里登记的键，派生键也算）。 */
    has(key: string): boolean {
        return Object.hasOwn(this.#source, key) || fieldOf(key) !== undefined
    }

    /** 底层原始记录：只有配置中心合并与诊断需要它，业务读取点用 `get()`。 */
    source(): Record<string, unknown> {
        return this.#source
    }

    /**
     * 派生一份新 `Env`（测试 / 覆盖文件 / 多入口各自持有一份）。
     *
     * 与 `set()` 的区别：原实例不变。契约夹具用它把一份完整基座改成单个用例
     * 需要的方言或路径，而不是在调用点再抄一份默认值表。
     */
    with(values: EnvironmentOverridesOf<TRegistry>): Env<TRegistry> {
        return new Env<TRegistry>({ ...this.#source, ...values })
    }

    /**
     * 一次性校验全部静态键，用来把「缺键」提前到启动期。
     *
     * 这是**通用**校验：遍历 schema，不针对某个键写特判。缺键 / 非法键会一次列全。
     */
    validate(): void {
        const problems: string[] = []
        const seen = new Set<string>()
        for (const key of Object.keys(mergedSchema().shape)) {
            try {
                this.#read(key)
            } catch (error) {
                const message = (error as Error).message
                // 派生键会带着同一个输入键的错误（DB_NAME / DB_USER / SQLITE_LOCATION
                // 都报「缺少 APP_ID」）；同一句只列一次，避免真正的缺键被重复行淹掉。
                if (!seen.has(message)) {
                    seen.add(message)
                    problems.push(message)
                }
            }
        }
        if (problems.length > 0) {
            throw new Error(`配置不完整：\n- ${problems.join('\n- ')}`)
        }
    }
}

/** 由一份原始环境造出 `Env`。 */
export function createEnv<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>(
    environment: Env<TRegistry> | Record<string, unknown>,
): Env<TRegistry> {
    return isEnv(environment) ? environment : new Env<TRegistry>(environment)
}

/** 兼容入口：等价于 {@link createEnv}。 */
export function loadConfig<TRegistry extends EnvironmentRegistry = EnvironmentRegistry>(
    environment: Record<string, unknown>,
): Env<TRegistry> {
    return createEnv<TRegistry>(environment)
}

/** 取 `Env` 的原始记录（没有注册过的普通对象原样返回）。 */
export function envSourceOf(env: Env): Record<string, unknown> {
    return env.source()
}

/**
 * 判断一个值是不是 `Env`（组合根用它避免重复包装）。
 *
 * 不只看 `instanceof`：同一个文件被「相对路径」与「包 subpath」两种方式 import 时，
 * 打包器可能得到两个类副本，`instanceof` 会失败；那时若把 `Env` 当成普通记录展开，
 * 私有字段不可枚举，配置会静默变成空对象。按方法面识别可以跨副本，代价只是
 * 一个对象同时具备 `get` / `getDynamic` / `source` 时会被当成 `Env`（可接受）。
 */
export function isEnv(value: unknown): value is Env {
    if (value instanceof Env) return true
    if (typeof value !== 'object' || value === null) return false
    const candidate = value as Partial<Env>
    return typeof candidate.get === 'function'
        && typeof candidate.getDynamic === 'function'
        && typeof candidate.source === 'function'
}

/**
 * 只允许由启动环境设置的键。
 *
 * 用**拒绝**清单而不是允许清单。允许清单的代价是「新增一个键必须改代码」，而这正是
 * 要消灭的东西；拒绝清单只挡必须由部署环境控制的键：
 * - 身份：`APP_*` —— 配置中心改身份等于把菜单 / 库名 / 发布目录换到另一个项目；
 * - 监听与路由：`HOST` / `PORT` / `API_PREFIX` —— 部署事实，且前端 `apiBase` 与它配对；
 * - 数据库连接：连库在配置中心之前，改了下一次启动才生效；
 * - 迁移开关：迁移已在配置中心之前跑完；
 * - 宿主租户：它只在 `HostOwnerTenantCompiletimePlugin` 里被读一次，解析结果绑成
 *   `HOST_OWNER_TENANT` 之后不再变。配置中心若在之后覆盖它，`env` 里的值与那个
 *   token 就会分叉，而两处都不报错。
 *
 * 功能包自己的启动期键（例如 `ADMIN_LOGIN_PASSWORD_OVERRIDE`）由该包在
 * `registerEnvironment(..., { startupOnly: [...] })` 里声明，本文件不记住它们。
 * 其余键（含 `IOT_*`、`JWT_*`、`MINIO_*`、将来新增的一切）都实打实地覆盖。
 */
const HOST_STARTUP_ONLY_KEYS: readonly string[] = [
    'APP_ID',
    'APP_NAME',
    'APP_TITLE',
    'APP_DOMAIN',
    'HOST',
    'PORT',
    'BACKEND_PORT',
    'API_PREFIX',
    'DB_DIALECT',
    'DATABASE_URL',
    'DB_HOST',
    'DB_PORT',
    'DB_NAME',
    'DB_USER',
    'DB_PASSWORD',
    'DB_SCHEMA',
    'SQLITE_LOCATION',
    'DB_SETTINGS_FILE',
    'DB_MIGRATION_ENABLED',
    'DB_OUT_OF_ORDER',
    'DB_IGNORE_MISSING',
    'DEFAULT_TENANT_ID',
]

/**
 * 当前进程里「配置中心不得覆盖」的键：宿主引导期键 + 各包 `startupOnly` 声明。
 *
 * 导出给管理界面 / 诊断用；覆盖路径自身只用 {@link applyConfigCenterRuntime}。
 */
export function startupOnlyKeysOf(): ReadonlySet<string> {
    return startupOnlyKeys()
}

function startupOnlyKeys(): ReadonlySet<string> {
    const keys = new Set(HOST_STARTUP_ONLY_KEYS)
    for (const registration of REGISTERED.values()) {
        for (const key of registration.startupOnly) keys.add(key)
    }
    return keys
}

/**
 * 连接业务库后读取配置中心，并以配置中心值**原地**覆盖可热读的字段。
 *
 * 原地覆盖（`env.assign`）而不是换一个新对象：`ENV` 在容器里只绑一次，所有
 * `@inject(ENV)` / `di.get(ENV)` 的持有者看到的是同一个实例。
 */
export async function applyConfigCenterRuntime<TRegistry extends EnvironmentRegistry>(
    env: Env<TRegistry>,
    center: ConfigCenterEnvReader,
    /** 报告被忽略的键名，不传递配置值。 */
    reportIgnored?: (keys: readonly string[]) => void,
): Promise<Env<TRegistry>> {
    const rows = await center.listEnv()
    const startupOnly = startupOnlyKeys()
    const overrides: Record<string, string> = {}
    const ignored: string[] = []
    for (const [key, value] of Object.entries(rows)) {
        if (startupOnly.has(key)) {
            // 只报「真的想改」的那些：配置中心里常年存着与 `.env` 相同的引导期值
            // （那是给下一次启动留的备份），把每一条都念一遍会让真正的告警被淹掉。
            if (String(env.getDynamic(key) ?? '') !== value) ignored.push(key)
            continue
        }
        overrides[key] = value
    }
    if (ignored.length > 0) reportIgnored?.(ignored)
    env.assign(overrides)
    return env
}
