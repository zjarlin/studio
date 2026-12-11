/**
 * 运行期配置的**通用记录形状**与动态键读取器。
 *
 * 这一层只回答三件事：
 *
 * 1. 配置对象长什么样：一组已知键 + 任意标量键（{@link OpenRecord}）；
 * 2. 动态键怎么读：`envValue` / `envPositiveInteger` / `envFlag`；
 * 3. 配置中心覆盖怎么合并：`applyConfigCenterOverrides`（解析器由宿主给）。
 *
 * **不在这里登记任何具体键**。静态骨架分两处：宿主核心键在 `./config.ts` 的
 * `HostEnvironmentSchema`，功能包的键由各包自己的 `backend/environment.ts` 注册进
 * `EnvironmentRegistry`（那是 `Env.get()` 补全的来源）。本文件只放「加一个纯动态键
 * 不需要发版」所依赖的形状和读取规则，供宿主、桌面壳与契约夹具复用。
 *
 * ## 为什么类型是「Record + 已知键」
 *
 * 环境变量与 `infra_config(category = 'env')` 的真源都在进程之外，键集合无法在
 * 编译期闭合。{@link OpenRecord} 的索引签名就是这条事实；`TKnown` 只给
 * 「代码按名字读、且需要 number / boolean 这类非 string 类型」的那一小批键保留
 * 精确类型。两种极端都会坏：
 *
 * - 只留 `Readonly<Record<string, Value>>`：`config.DB_DIALECT` / `config.PORT` 退化成
 *   `string | number | boolean | undefined`，启动校验的结果在类型上被擦掉；
 * - 只留 `TKnown`：schema 末端没有 catchall，配置中心新增的键会被静默 strip，
 *   加的人以为生效了，读的人拿不到值，两边都不报错。
 *
 * 因此「它是一个 Record」和「它有精确的已知键」不是二选一，而是同一份类型的两个面。
 */

/** 运行期配置允许的标量。复合值（对象 / 数组）无法从 `.env` 表达，一律不进配置记录。 */
export type Scalar = string | number | boolean

/** 记录里的值；`undefined` 只表示「这个键没配」，与空串不同。 */
export type Value = Scalar | undefined

/**
 * 开放记录：`TKnown` 是静态骨架，`Readonly<Record<string, Value>>` 承接配置中心 / 环境里
 * 新增的任意标量键，且整份对象只读。
 *
 * 这个名字只描述形状，不带模块名：同一形状可以给任何「已知键 + 开放标量键」的边界用。
 * 动态键读取必须走 {@link envValue} / {@link envPositiveInteger} / {@link envFlag}，
 * 不要直接把 `config[key]` 当字符串用 —— 那会丢掉类型收窄的唯一入口。
 */
export type OpenRecord<TKnown extends object = object> = TKnown & Readonly<Record<string, Value>>

/**
 * `Env` 的结构化读取面：任何提供 `getDynamic(key)` 的环境实现都满足它。
 *
 * 动态键读取器因此既能接收普通记录（脚本 / 夹具），也能接收注入的 `Env`，
 * 不需要把 `Env` 类反向 import 进这一层（避免循环依赖）。
 */
export interface EnvironmentReader {
    /**
     * 动态键读取：键名在编译期不闭合（配置中心新增的键），返回 `Scalar | undefined`。
     *
     * `Env.get()` 只接受已注册的键（写错键名是编译错误）；这里刻意不叫 `get`，
     * 避免「已知键」与「动态键」在同一个签名上失去类型保护。
     */
    getDynamic<T extends Scalar = Scalar>(key: string): T | undefined
}

/** 动态键读取器接受的两种形状。 */
export type ConfigReader = OpenRecord | EnvironmentReader

function rawValue(config: ConfigReader, key: string): unknown {
    const reader = config as Partial<EnvironmentReader> & { get?: (key: string) => unknown }
    if (typeof reader.getDynamic === 'function') return reader.getDynamic.call(config, key)
    // 兼容只有 `get(key: string)` 的旧记录实现；`Env` 一律走上面的 `getDynamic`。
    if (typeof reader.get === 'function') return reader.get.call(config, key)
    return (config as OpenRecord)[key]
}

const TRUE_VALUES: ReadonlySet<string> = new Set(['1', 'true', 'yes', 'on'])
const FALSE_VALUES: ReadonlySet<string> = new Set(['0', 'false', 'no', 'off', ''])

/**
 * 环境变量词表：`1/true/yes/on`、`0/false/no/off/空`。
 *
 * 返回 `undefined` 表示「不是这套词表里的值」，由调用方决定是报错（{@link envFlag}）
 * 还是交给别的校验器（宿主的 Zod schema）。布尔原样返回，是为了同时服务
 * `process.env`（字符串）与 `options.config`（测试 / 桌面壳可能直接给 boolean）。
 */
export function configBoolean(value: unknown): boolean | undefined {
    if (typeof value === 'boolean') return value
    if (typeof value !== 'string') return undefined
    const normalized = value.trim().toLowerCase()
    if (TRUE_VALUES.has(normalized)) return true
    if (FALSE_VALUES.has(normalized)) return false
    return undefined
}

/**
 * 动态键的读取入口：静态骨架之外的键都从这里取。
 *
 * 为什么要有它：`config[key]` 的类型是 `ConfigValue`，直接当字符串用会丢类型检查；
 * 而把这些键塞进静态骨架又要求发版。两者的取舍是**保留动态、在读取点收窄** ——
 * 类型不安全被压缩到一个函数里。
 */
export function envValue(config: ConfigReader, key: string): string | undefined {
    const value = rawValue(config, key)
    if (value === undefined) return undefined
    if (typeof value === 'string') return value
    // 静态键也会被动态读取（例如 worker 读 `PLUGIN_TICK_MS` 时传入同名前缀的键），
    // 数字 / 布尔按文本还原，语义与「配置中心里存的就是文本」一致。
    return String(value)
}

/**
 * 动态键读正整数。语义与 Kotlin `positiveLong` 一致：非正整数直接报错，不静默回落。
 *
 * 没有 `fallback` 参数：缺键返回 `undefined`，由调用点决定「未配置」的语义；
 * 非法值（0 / 负数 / 非数字）仍然当场抛错。不要为了少写一个分支把默认值塞回这里。
 */
export function envPositiveInteger(config: ConfigReader, key: string): number | undefined {
    const raw = envValue(config, key)
    if (raw === undefined || raw.trim() === '') return undefined
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`${key} 必须是正整数：${raw}`)
    }
    return parsed
}

/**
 * 动态键读布尔：与静态键共用 `1/true/yes/on`、`0/false/no/off/空` 这套词表。
 *
 * 同样没有默认值：缺键返回 `undefined`，读取点显式处理；非法值抛错。
 */
export function envFlag(config: ConfigReader, key: string): boolean | undefined {
    const raw = envValue(config, key)
    if (raw === undefined) return undefined
    const parsed = configBoolean(raw)
    if (parsed === undefined) {
        throw new Error(`${key} 必须是布尔值（1/true/yes/on 或 0/false/no/off）：${raw}`)
    }
    return parsed
}

/** 配置中心里 `category = env` 的全部行：键名 → 文本值。 */
export interface ConfigCenterEnvReader {
    listEnv(): Promise<Readonly<Record<string, string>>>
}

/** {@link applyConfigCenterOverrides} 的宿主编排参数。 */
export interface ApplyConfigCenterOverridesOptions<TConfig extends OpenRecord> {
    /**
     * 只允许由启动环境设置的键。
     *
     * 用**拒绝**清单而不是允许清单：允许清单会让「新增一个键」必须改代码，而漏写时
     * 配置中心里的那一行会静默失效。拒绝清单只挡必须由部署环境控制的引导期键。
     */
    readonly startupOnlyKeys: readonly string[]
    /** 覆盖后整份重新解析：配置中心的值照样要过宿主静态键的校验器。 */
    readonly parse: (environment: Record<string, unknown>) => TConfig
    /** 报告被忽略的键名，不传递配置值。 */
    readonly reportIgnored?: (keys: readonly string[]) => void
}

/**
 * 连接业务库后，用配置中心的值覆盖可热读字段。
 *
 * 读的是**全部**行而不是一份白名单：白名单会让「加一行」必须改代码，且漏写时静默
 * 失效。覆盖后交给宿主的 `parse` 重新解析一遍 —— 静态键的校验器仍然生效，写坏了
 * 在启动时就报错，而不是等到某条业务路径上变成 `NaN`。
 *
 * 宿主形状由泛型 `TConfig` 决定；这个函数不认识 `DB_*` / `JWT_*` / `IOT_*`。
 */
export async function applyConfigCenterOverrides<TConfig extends OpenRecord>(
    base: TConfig,
    center: ConfigCenterEnvReader,
    options: ApplyConfigCenterOverridesOptions<TConfig>,
): Promise<TConfig> {
    const rows = await center.listEnv()
    const overrides: Record<string, string> = {}
    const ignored: string[] = []
    for (const [key, value] of Object.entries(rows)) {
        if (options.startupOnlyKeys.includes(key)) {
            // 只报「真的想改」的那些：配置中心里常年存着与 `.env` 相同的引导期值
            // （那是给下一次启动留的备份），把每一条都念一遍会让真正的告警被淹掉。
            if (String(base[key] ?? '') !== value) ignored.push(key)
            continue
        }
        overrides[key] = value
    }
    if (ignored.length > 0) options.reportIgnored?.(ignored)
    if (Object.keys(overrides).length === 0) return base
    return options.parse({ ...base, ...overrides })
}
