/**
 * 驱动配置的**只读校验**：`POST /iot/driver/config/validate` 与
 * `POST /iot/ingestion/config/validate` 共用的一份纯计算实现。
 *
 * 冻结 Kotlin 的两条端点都没有自己的业务，它们只是把
 * `DriverConfigValidator.validate()` 的结果原样返给页面（`{valid, errors}`）：
 *
 * - `DriverController`（`/iot/driver/config/validate`）直接持有那个校验器；
 * - `ThingModelIngestionController`（`/iot/ingestion/config/validate`）路由到同一份
 *   `DriverConfigValidator`，因为接入面板与驱动面板问的是同一件事。
 *
 * 同一份校验器也服务写侧（`iot/{driver,thing}-binding` 的 create/upsert/update），
 * 差别只在消费方式：
 *
 * - 只读端点把 `errors` **逐条**放进响应数组，页面按字段逐行标红；
 * - 写侧用 `errors.joinToString("；")` 拼成一句 `ValidationException`，400 回给调用方。
 *
 * 上一版 TS 的写侧校验在第一条错误处就 `throw`，所以「缺 host + port 类型不对」
 * 只能报出前者。本轮把收集与判定拆开，写侧改成拼接、只读端点直接返回数组。
 *
 * ## 为什么它住在驱动包
 *
 * 判据的两块输入都在这里：能力目录（`listCapabilities()`）与两套通用 schema
 * （`genericSchemas()`）。放在任一个消费方（`iot-device` 的接入面板）都会让另一个
 * 消费方（`/iot/driver/*`）反向依赖一个更上层的装配包。驱动包是这条依赖链的叶子，
 * 校验器与它读的目录同住一个包，才不会为了复用而再造第二份判据。
 *
 * ## 判据来自冻结 JVM 逐条实测（`:48098`）
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | 能力键非空但不存在 / 大小写不符 / 带前后空格 | 400 `专有编解码能力不存在: <原文>` |
 * | 能力键为 `null` / `''` / 纯空白 | 走通用 schema 分支 |
 * | `config` 不是对象（字符串 / 数组 / 数字 / 布尔 / `null`） | `valid:false`，`配置 类型必须为 object` |
 * | `config` 缺键 | 顶层形状 400，与其它端点同一句 |
 * | `binding` 为 `null` | 顶层形状 400 |
 * | `binding` 为 `0` / `"false"` | 通用连接 schema |
 * | `binding` 为 `2` / `"true"` / `1` | 通用点位 schema |
 * | `binding` 为 `1.5` / `1.0` / `1e0` | 顶层形状 400（Jackson 不能把浮点 token 强转成布尔） |
 * | 对象 `required` 缺项 | 一次收齐，各自一条 `配置.x 不能为空` |
 * | 值为 `null` | 同时产生「不能为空」与「类型必须为 …」两条 |
 * | 嵌套类型不符 | 只报 `配置.x 类型必须为 integer`，不再往下递归 |
 * | `enum` 不符 | `配置.x 必须是 A, B 之一` |
 * | schema 未声明的键 | 忽略，不报错 |
 * | `mappings: []` | 长度为零的数组**算已提交**，不报「不能为空」 |
 * | `required` 之外、但 `properties` 里有的键 | 只有提交了才校验 |
 * | `capabilityKey: 5` / `1.5` / `1e3` / `true` | 400，文案用 token 原文 |
 * | `capabilityKey: {}` / `[]` | 顶层形状 400（不能强转成字符串） |
 * | `port: 1.0` / `1e3` / `502.0` | `配置.port 类型必须为 integer`（浮点 token 不是整型节点） |
 *
 * ## 数字原文必须从保真解析的旁表取
 *
 * `1.0` 与 `1` 在朴素 `JSON.parse` 后都是 `1`，两者的差别只存在于 token 原文。
 * `@zjarlin/json-kit` 的保真解析**不改值的形状**，而是把每个数字 token 的原文记在
 * `NumberSources` 旁表里（见 `json-kit` 的 `parseJsonWithNumberSources()`）。所以：
 *
 * - 控制器必须用 `parseJsonWithNumberSources(rawBody)` 拿「值 + 旁表」，再把两者一起
 *   交给本文件；只交值会让 `{"port":1.0}` 在 TS 通过、在 JVM 报错。
 * - 19 位整数同理：`JSON.parse` 已把它舍成 `2121000000000000000`，文案必须用
 *   `exactIntegerTextAt()` 的原文 `2121000000000000009`。
 *
 * 本文件不碰数据库、不建立连接，只依赖驱动包的静态目录。
 */
import { Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { genericSchemas, listCapabilities } from './catalog.ts'
import type { JsonSchema } from '../shared/index.ts'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/platform-http/backend'
import { exactIntegerTextAt, type NumberSources } from '@zjarlin/json-kit/shared'

/** 校验结果；`valid` 恒等于 `errors.length === 0`，与 Kotlin 数据类同形。 */
export interface DriverConfigValidationResult {
  readonly valid: boolean
  readonly errors: readonly string[]
}

/**
 * 解析后的请求：三个字段 + 数字原文旁表。
 *
 * `sources` 与 `config` 必须来自**同一次**解析（两棵树上的 `WeakMap` 键对不上）。
 * 走 `parseJsonWithNumberSources()` 的调用方天然满足；手工构造时传 `null` 表示
 * 「没有原文索引」，退化为朴素判据（测试里构造夹具会用到）。
 */
export interface DriverConfigValidationInput {
  readonly capabilityKey: string | null
  readonly config: unknown
  readonly binding: boolean
  readonly sources: NumberSources | null
}

/**
 * 校验入口：解析后的请求体 → `{valid, errors}`。
 *
 * 能力键非空但不在目录里时**抛 400**，不是返回 `valid:false` —— Kotlin 的
 * `catalog.requireCapability()` 直接 `IllegalArgumentException`，平台把它翻成 400。
 * 把这类「引用错误」与「字段值不合法」混在同一个数组里，页面就无法区分
 * 「你填错了」与「你选的能力这台服务器上没有」。
 */
export function validateDriverConfig(input: DriverConfigValidationInput): DriverConfigValidationResult {
  const schema = schemaFor(input)
  const errors = collectSchemaErrors(input.config, schema, input.sources)
  return { valid: errors.length === 0, errors }
}

/**
 * 解析请求体，判据与 Kotlin `call.receive<DriverConfigValidationRequest>()` 对齐。
 *
 * 缺 `config` 键、`binding` 为 `null` 或浮点 token 都是**顶层形状 400**；这与
 * 「`config` 是 `null` 但键存在」不同 —— 后者进校验器得到 `配置 类型必须为 object`。
 * 两者的前端表现一个是「请求坏了」，另一个是「字段要你选」，所以不能合并。
 */
export function driverConfigValidationInputOf(
  body: Readonly<Record<string, unknown>>,
  sources: NumberSources | null = null,
): DriverConfigValidationInput {
  if (!Object.prototype.hasOwnProperty.call(body, 'config')) throw driverBodyShapeError()
  const capabilityKey = capabilityKeyOf(body, sources)
  const binding = bindingOf(body, sources)
  return { capabilityKey, config: body['config'], binding, sources }
}

/** 能力键：空串、纯空白与缺席同义（Kotlin 的 `takeIf(String::isNotBlank)`）。 */
function capabilityKeyOf(body: Readonly<Record<string, unknown>>, sources: NumberSources | null): string | null {
  const value = body['capabilityKey']
  if (value === null || value === undefined) return null
  const text = driverPropertyTextOf(body, 'capabilityKey', sources)
  if (text === null) throw driverBodyShapeError()
  return text.trim().length === 0 ? null : text
}

/**
 * `binding`：缺席为 `false`，布尔取自身，整数与字符串按 Jackson 的宽松强转。
 *
 * 两条判据都来自实测：
 *
 * - **浮点 token 一律 400**：`1.5`、`1.0`、`1e0` 在 JVM 都是顶层形状错误，
 *   因为 Jackson 拒绝把 `DoubleNode` 强转成布尔。只看 `Number.isInteger(value)`
 *   会把 `1.0` 放过去（朴素解析后它就是 `1`）。
 * - **字符串按 `Boolean.parseBoolean()`**：只有 `"true"`（忽略大小写）为真，
 *   于是 `"false"` 走连接 schema、`"True"` 走点位 schema。`Boolean("false")`
 *   会得到相反结果。
 */
function bindingOf(body: Readonly<Record<string, unknown>>, sources: NumberSources | null): boolean {
  const value = body['binding']
  if (value === null) throw driverBodyShapeError()
  if (value === undefined) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') {
    // 值已丢原文时退回整型判据；带旁表时连 `1.0` 也不会被当成整数。
    if (numberTokenAt(body, 'binding', sources)?.includes('.') || /[eE]/.test(numberTokenAt(body, 'binding', sources) ?? '')) {
      throw driverBodyShapeError()
    }
    if (!Number.isInteger(value)) throw driverBodyShapeError()
    return value !== 0
  }
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  throw driverBodyShapeError()
}

/**
 * Jackson `JsonNode.asString()` 的可强转集合。
 *
 * 对象与数组会抛 `JsonNodeException`，平台翻成同一句顶层形状 400；数字与布尔
 * 取 token 原文。19 位整数必须经 {@link numberTokenAt} 取原文，否则 400 文案里
 * 会出现被舍过的 `2121000000000000000`。
 */
export function driverPropertyTextOf(
  parent: Readonly<Record<string, unknown>>,
  slot: string,
  sources: NumberSources | null,
): string | null {
  const value = parent[slot]
  if (typeof value === 'string') return value
  if (typeof value === 'number') return numberTokenAt(parent, slot, sources) ?? String(value)
  if (typeof value === 'boolean') return String(value)
  return null
}

/**
 * 取某个槽位的**数字 token 原文**。
 *
 * 优先查旁表（`parseJsonWithNumberSources()` 的产物），再退回 19 位整数旁表；
 * 两者都没有时返回 `undefined`，调用方按朴素判据处理。**不**做 `String(value)`：
 * 那会把 19 位整数舍成另一个字面量。
 */
function numberTokenAt(
  parent: object,
  slot: string,
  sources: NumberSources | null,
): string | undefined {
  const fromSources = sources?.slots.get(parent)?.get(slot)
  if (fromSources !== undefined) return fromSources
  return exactIntegerTextAt(parent, slot)
}

/** 按能力键与 `binding` 选 schema；能力键不存在时抛 400。 */
function schemaFor(input: DriverConfigValidationInput): JsonSchema {
  const key = input.capabilityKey
  if (key === null) {
    const schemas = genericSchemas()
    return input.binding ? schemas.bindingSchema : schemas.connectionSchema
  }
  const capability = listCapabilities().find((item) => item.capabilityKey === key)
  if (capability === undefined) {
    throw platformError('validation', `专有编解码能力不存在: ${key}`)
  }
  return input.binding ? capability.bindingSchema : capability.configSchema
}

/**
 * `DriverConfigValidator.validateNode()` 的逐行还原，改成**收集**而不是抛出。
 *
 * 四段顺序与 Kotlin 一致，`type` 不符时当场返回（不再看 `required`、`properties`
 * 与 `enum`）：
 *
 * 1. `type` 不符 → `$path 类型必须为 $type`；
 * 2. `object` 的 `required` 缺项 → 每项一条 `$path.$name 不能为空`；
 * 3. 已提交的每个声明属性递归；
 * 4. `enum` 不符 → `$path 必须是 a, b 之一`。
 *
 * `required` 判据是 `value[name] == null || value[name].isNull`：`undefined` 与
 * `null` 都算缺，`0` / `''` / `false` / `[]` / `{}` 都不算。`null` 值会同时触发
 * 第 2 段的「不能为空」与第 3 段的「类型必须为 …」，与 JVM 实测一致。
 */
function collectSchemaErrors(
  value: unknown,
  schema: JsonSchema,
  sources: NumberSources | null,
  parent: object | null = null,
  slot: string | null = null,
  path = '配置',
): string[] {
  const errors: string[] = []
  const expected = schema.type
  if (!matchesSchemaType(value, expected, parent, slot, sources)) {
    errors.push(`${path} 类型必须为 ${expected}`)
    return errors
  }
  if (expected === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    for (const name of schema.required ?? []) {
      if (record[name] === null || record[name] === undefined) {
        errors.push(`${path}.${name} 不能为空`)
      }
    }
    for (const [name, child] of Object.entries(schema.properties ?? {})) {
      if (!Object.prototype.hasOwnProperty.call(record, name)) continue
      errors.push(...collectSchemaErrors(record[name], child, sources, record, name, `${path}.${name}`))
    }
  }
  const allowed = schema.enum ?? []
  if (allowed.length > 0 && !allowed.includes(String(value))) {
    errors.push(`${path} 必须是 ${allowed.join(', ')} 之一`)
  }
  return errors
}

/**
 * `DriverConfigValidator.matchesType()` 的逐条对应。
 *
 * `integer` 的判定要区分 `1.0` 与 `1`：JVM 的 `isIntegralNumber()` 对 `1.0` 为
 * `false`。判据看 token 原文（`^-?\d+$`），不看解析后的 `number` —— 后者已经把
 * `1.0` 归一成 `1`。19 位整数同样是整型节点（`9223372036854775807` 收）。
 */
function matchesSchemaType(
  value: unknown,
  expected: string | undefined,
  parent: object | null,
  slot: string | null,
  sources: NumberSources | null,
): boolean {
  const raw = typeof value === 'number' && parent !== null && slot !== null
    ? numberTokenAt(parent, slot, sources)
    : undefined
  switch (expected) {
    case undefined: return true
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value)
    case 'array': return Array.isArray(value)
    case 'string': return typeof value === 'string'
    // token 原文是整型写法才算整型；没有原文时退回「整数 number」。
    case 'integer': return raw !== undefined ? /^-?\d+$/.test(raw) : typeof value === 'number' && Number.isInteger(value)
    case 'number': return typeof value === 'number'
    case 'boolean': return typeof value === 'boolean'
    default: return true
  }
}

/** 顶层形状 400；文案与平台其它接收 JSON 的端点逐字一致。 */
export function driverBodyShapeError(): Error {
  return platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}

/**
 * 只读校验服务：保留给按依赖注入取用的调用方（接入面板的
 * `IngestionConfigValidationService` 就是它的别名）。驱动控制器直接调纯函数，
 * 因为它只需要同一份判据，不需要额外实例。
 *
 * 它是无状态纯计算的薄壳，`@Single()` 让 `cordis-ext` 自动登记；不要为此建
 * 单例缓存或外部依赖。两个端点读的是同一份判据。
 */
@Single()
export class DriverConfigValidationService {
  validate(input: DriverConfigValidationInput): DriverConfigValidationResult {
    return validateDriverConfig(input)
  }

  inputOf(
    body: Readonly<Record<string, unknown>>,
    sources: NumberSources | null = null,
  ): DriverConfigValidationInput {
    return driverConfigValidationInputOf(body, sources)
  }
}
