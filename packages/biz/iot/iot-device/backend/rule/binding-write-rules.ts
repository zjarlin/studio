/**
 * `iot/{driver,thing}-binding` 写侧的**业务规则**贡献点。
 *
 * 这两条是 Kotlin `IotDriverBindingMutationImpl` / `IotThingBindingMutationImpl`
 * 的逐条还原（jar 里反编译出来的全部逻辑只有这么点）：
 *
 * ```kotlin
 * class IotDriverBindingMutationImpl(bindingValidator, pollingValidator) : CrudMutationSpi<…> {
 *     override fun beforeCreate(entity) = validate(entity)
 *     override fun beforeUpsert(entity) = validate(entity)
 *     override fun beforeUpdate(entity) = validate(entity)
 *     private fun validate(entity) {
 *         bindingValidator.validate(entity.capabilityKey, entity.capabilityVersion, entity.configuration, false)
 *         pollingValidator.validate(entity)          // ← 只有 driver 侧有
 *     }
 * }
 * ```
 *
 * ## 为什么这两条不做成「手写的写侧服务」
 *
 * 因为 `create` / `upsert` / `update` 三条端点的**其余部分**（强转、必填文案、
 * 拦截器、`modifiedEntity` 的三份键集、受影响行数）在契约 CRUD 里已经是对的 --
 * 手写实现等于把那份判据抄第二遍，而两份抄本迟早分叉。这里只补契约说不出来的
 * 那一层：`capabilityKey` 指向的能力清单是本进程的静态资源，不是库里的表。
 *
 * ## 判据全部来自真库实测（`:48098`）
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `capabilityKey` 缺席 + `configuration` 缺席 | 400 `字段 configuration 不能为空`（契约先判） |
 * | `capabilityKey` 缺席 + `configuration` 齐全 | 500 `UnloadedException: capabilityKey`（JVM 缺陷） |
 * | `capabilityKey: ''` + `capabilityVersion` 缺席 | 500 `UnloadedException: capabilityVersion`（同上） |
 * | `capabilityKey: null` + `capabilityVersion: null` + 通用配置 | **200**（走通用 schema 分支） |
 * | `capabilityKey: 'NOPE'` + `capabilityVersion: '1.0.0'` | 400 `专有编解码能力不存在: NOPE` |
 * | `capabilityKey: 'modbus_tcp'`（小写） | 400 `专有编解码能力不存在: modbus_tcp`（大小写敏感） |
 * | 版本不匹配 | 400 `专有编解码能力版本不匹配: MODBUS_TCP，配置为 9.9.9，当前为 1.0.0` |
 * | 版本提交 `null` | 400 同一句，`配置为 null` |
 * | `configuration: {}`（缺 host/port/unitId） | 400 `配置.host 不能为空；配置.port 不能为空；配置.unitId 不能为空` |
 * | `configuration: '{}'`（字符串） | 400 `配置 类型必须为 object` |
 * | `configuration: [1]`（数组） | 400 `配置 类型必须为 object` |
 * | 通用分支 `transport: 'XXX'` | 400 `配置.transport 必须是 MQTT, TCP, HTTP, POLLING, SIMULATOR, CUSTOM 之一` |
 * | 通用分支缺 `transport` | 400 `配置.transport 不能为空` |
 *
 * ## 三条**有意偏离**（都不复制）
 *
 * 1. **`capabilityKey` 缺席 / `''` 时的 500**：那是 Jimmer Draft 的
 *    `UnloadedException` 漏成 500，不是语义。这里按意图处理 -- `''` 与 `null`
 *    与缺席**三者同义**（都当「没有专有能力」），走通用 schema 分支。
 * 2. **`capabilityVersion` 缺席 / 为 `null` 时的两种处置**：JVM 在
 *    `capabilityKey` 非空时会把缺席判成 500（UnloadedException）、把 `null` 判成
 *    400 版本不匹配。这里统一按「与能力的 `version` 比」判 -- 缺席与 `null` 都
 *    拿不到匹配值，于是都是 400 版本不匹配。差别只在「400 而不是 500」。
 * 3. **`thing-binding` 的 `create` 恒 400**（`字段 thingModelId 不能为空`，四种形状
 *    实测都是）：那是 JVM 冻结实现自身的缺陷（契约把 `thingModelId` 声明成必填，
 *    而前端传的是 `0` 哨兵）。不为对齐而复刻。
 */
import { Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { ContractWriteRule, type ContractWriteValues } from '@zjarlin/system-contract-crud/backend'
import { genericSchemas, listCapabilities } from '@zjarlin/iot-driver-ui/backend/catalog'
import type { JsonSchema } from '@zjarlin/iot-driver-ui/shared'
import { parsePollingConfiguration } from './polling-configuration.ts'

/**
 * 一条绑定写侧的规则基类：`models` 与调用顺序由子类给。
 *
 * `order` 用 10 / 20 而不是 0 / 1：留出中间位给将来的规则插进来，而不必改现有两条。
 */
abstract class BindingWriteRule extends ContractWriteRule {
  readonly models: readonly string[]

  constructor(...models: readonly string[]) {
    super()
    this.models = models
  }
}

/**
 * 能力校验：`DriverBindingValidator.validate` 的 TS 版。
 *
 * 两条分支的**分界线是 `capabilityKey` 是否为空串**（Kotlin 的
 * `capabilityKey?.takeIf(String::isNotBlank)`），不是「有没有提交」：
 * `''` 与 `null` 与缺席**三者同义**，都走通用 schema 分支。
 */
@Single(ContractWriteRule)
export class CapabilityBindingRule extends BindingWriteRule {
  override readonly id = 'iot-assembly.capability-binding'
  /** 版本校验先于轮询校验：JVM 的 `validate()` 里 `bindingValidator` 在前。 */
  override readonly order = 10

  constructor() {
    super('iotDriverBinding', 'iotThingBinding')
  }

  override beforeWrite(_phase: unknown, values: ContractWriteValues): void {
    const key = textOrNull(values.get('capabilityKey'))
    const configuration = jsonOf(values.get('configuration'))
    if (key === null) {
      // 通用分支：schema 由 `ThingModelIngestionRuntime` 给（本仓是
      // `genericSchemas()` 的静态还原）。`binding` 那一位区分两类绑定。
      const schemas = genericSchemas()
      const schema = this.isThingBinding(values) ? schemas.bindingSchema : schemas.connectionSchema
      assertAgainstSchema(configuration, schema)
      return
    }
    const capability = listCapabilities().find((item) => item.capabilityKey === key)
    if (capability === undefined) {
      throw platformError('validation', `专有编解码能力不存在: ${key}`)
    }
    const version = textOrNull(values.get('capabilityVersion'))
    if (capability.version !== version) {
      throw platformError(
        'validation',
        `专有编解码能力版本不匹配: ${key}，配置为 ${version ?? 'null'}，当前为 ${capability.version}`,
      )
    }
    const schema = this.isThingBinding(values) ? capability.bindingSchema : capability.configSchema
    assertAgainstSchema(configuration, schema)
  }

  /**
   * 这一行是 `iotThingBinding` 而不是 `iotDriverBinding`。
   *
   * 判据是**列**而不是 `models`：同一条规则服务两个模型，而 `models` 是「管哪些」，
   * 不是「这一次是哪个」。`thingModelId` 只有 thing-binding 有（见 `entities.ts`）。
   */
  private isThingBinding(values: ContractWriteValues): boolean {
    return values.has('thingModelId')
  }
}

/**
 * 轮询校验：`PollingBindingValidator.validate` 的 TS 版。
 *
 * Kotlin 侧四段：
 *
 * ```kotlin
 * if (entity.configuration["transport"] != "POLLING") return
 * if (entity.status != 1) return                                  // 停用的行可以留着坏配置
 * require(entity.capabilityKey.isNullOrBlank()) { "轮询采集通过连接地址选择协议，无需专有编解码能力" }
 * reader.validate(PollingConfigurationParser.parse(entity.configuration))
 * if (!exists("SELECT 1 FROM iot_device WHERE id = ? AND deleted = 0", ownerNodeId))
 *     throw ValidationException("请选择有效设备")
 * ```
 *
 * 「停用的行可以留着坏配置」这一条很重要：它让「先停用、再清配置」这条路成立。
 * 少了它，运维必须先改成合法配置才能停用一条连不上的设备。
 *
 * ## 判据分工
 *
 * 第三段之后的**静态部分**（`parse` 加两个值对象构造器的全部 `require`）在
 * {@link parsePollingConfiguration}（`rule/polling-configuration.ts`）里 ——
 * 那是一份纯函数，顺序与文案逐格对过 JVM。这里只做前面三段与「取出配置」。
 *
 * 剩下**两条有意偏离**，都不复制：
 *
 * 1. `reader.validate()`（plc4x 的 `getDriverForUrl` + 逐点 `prepareTag`）不做。
 *    它在 JVM 上对不认识的协议与坏地址抛的是 plc4x 自己的异常，**漏成 500**；
 *    本仓的地址换算在 worker 侧，HTTP 进程不为一句地址语法去起协议栈。
 * 2. `iot_device` 存在性那条**也不做**：它是跨表判据（JVM 直接发一条 SQL），
 *    而 {@link ContractWriteRule.beforeWrite} 的契约就是「只拿这一行、不碰库」
 *    —— 加一个读端口会让每条规则都被迫在签名上声明一个连接，收益是一句文案。
 *    真正挡住「幽灵属主」的是库约束与外键，以及前端永远送真设备 id
 *    （`owner.id` 来自装配视图的 owner）。
 *
 * ## 实测记录（`:48098`，`status=1`、`capabilityKey=null`）
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `points` 与 `connectionString` 都缺 | 400 `请配置采集点位`（points 先判） |
 * | `points: []` + `connectionString` 缺 | 400 `connectionString 不能为空` |
 * | `intervalMillis: 1` | 400 `采集周期须为 1 秒至 24 小时` |
 * | `intervalMillis: "5"` / `5.5` | 400 `intervalMillis 必须为整数` |
 * | `timeoutMillis: 499` / `60001` | 400 `读取超时须为 0.5 至 60 秒` |
 * | `connectionString: 'x'`（无 `://`） | 400 `设备连接地址格式不合法` |
 * | `connectionString` 2049 字符 | 400 同上 |
 * | `identifier: '温度'` / `'1a'` / `'.a'` | 400 `属性标识格式不合法: <原样>` |
 * | `address` 513 字符 | 400 `点位地址不能为空且不能超过 512 字符` |
 * | `scale: "1"` | 400 `scale 必须为数值` |
 * | 两个点同 `identifier` | 400 `属性标识不能重复` |
 * | 501 个点 | 400 `每个连接须配置 1 至 500 个点位` |
 * | **以上全部合格** + 幽灵 `ownerNodeId` | 400 `请选择有效设备`（本仓不做，见偏离 2） |
 * | 一切合格 + 真设备 id | 200 |
 */
@Single(ContractWriteRule)
export class PollingBindingRule extends BindingWriteRule {
  override readonly id = 'iot-assembly.polling-binding'
  override readonly order = 20

  constructor() {
    super('iotDriverBinding')
  }

  override beforeWrite(_phase: unknown, values: ContractWriteValues): void {
    const configuration = jsonOf(values.get('configuration'))
    if (transportOf(configuration) !== 'POLLING') return
    if (statusOf(values.get('status')) !== 1) return
    if (textOrNull(values.get('capabilityKey')) !== null) {
      throw platformError('validation', '轮询采集通过连接地址选择协议，无需专有编解码能力')
    }
    // `PollingConfigurationParser.parse()` 加两个值对象构造器的全部 `require`。
    // 形状已经由 `transportOf()` 判过是对象，`jsonOf()` 只会给对象或 `null`。
    parsePollingConfiguration(configuration ?? {})
  }
}

// ------------------------------------------------------------------ schema 校验

/**
 * `DriverConfigValidator.validateNode` 的逐行还原。
 *
 * 四件事，顺序与 Kotlin 一致：
 *
 * 1. `type` 对不上 -> `$path 类型必须为 ${type}`（**当场 return**，不再往下看）
 * 2. `object` 的 `required` 缺项 -> `$path.$name 不能为空`（**一次收齐**，用 `；` 连）
 * 3. 每个已提交的属性递归下去（**只查提交过的**：schema 里的可选属性不判）
 * 4. `enum` 不在里面 -> `$path 必须是 a, b 之一`
 *
 * 第 2 条要注意 Kotlin 是 `filter { value[name] == null || value[name].isNull }` --
 * 值为 `null` 也算缺，而值为 `0` / `''` / `false` **不算**。实测支持这一条：
 * `{"host": ""}` 通过（空串不是 null），`{}` 报三条。
 */
function assertAgainstSchema(value: unknown, schema: JsonSchema, path = '配置'): void {
  const expected = (schema as { type?: string }).type
  if (!matchesType(value, expected)) {
    throw platformError('validation', `${path} 类型必须为 ${expected}`)
  }
  if (expected === 'object' && value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const required = (schema as { required?: readonly string[] }).required ?? []
    const missing = required.filter((name) => record[name] === null || record[name] === undefined)
    if (missing.length > 0) {
      throw platformError('validation', missing.map((name) => `${path}.${name} 不能为空`).join('；'))
    }
    const properties = (schema as { properties?: Record<string, JsonSchema> }).properties ?? {}
    for (const [name, child] of Object.entries(properties)) {
      if (!Object.hasOwn(record, name)) continue
      assertAgainstSchema(record[name], child, `${path}.${name}`)
    }
  }
  const allowed = (schema as { enum?: readonly string[] }).enum ?? []
  if (allowed.length > 0 && !allowed.includes(String(value))) {
    throw platformError('validation', `${path} 必须是 ${allowed.join(', ')} 之一`)
  }
}

/** `DriverConfigValidator.matchesType` 的逐条对应（`matchesType` 是私有函数，照抄判据）。 */
function matchesType(value: unknown, expected: string | undefined): boolean {
  switch (expected) {
    case undefined: return true
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value)
    case 'array': return Array.isArray(value)
    case 'string': return typeof value === 'string'
    // Jackson 的 `isIntegralNumber()` 对 `1.0` 是 **false**（它不是整型节点）。
    // 而 JSON.parse 把 `1.0` 变成 `1`（number），两者在这里已经分不开了 --
    // 那是 `legacy-body.ts` 记着的那条已知偏离（原文丢了）。
    case 'integer': return typeof value === 'number' && Number.isInteger(value)
    case 'number': return typeof value === 'number'
    case 'boolean': return typeof value === 'boolean'
    default: return true
  }
}

// ------------------------------------------------------------------ 取值

/** 空串与缺席同义（Kotlin 的 `takeIf(String::isNotBlank)`）。 */
function textOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.trim().length === 0 ? null : value
}

/**
 * 列里的 `configuration` -> 对象。
 *
 * 写侧在规则之前已经把它强转成 **JSON 原文**（见 `contract-write.ts` 的
 * `objectColumnOf`），所以这里是 `JSON.parse` 而不是「原样用」。
 * 解析失败 -> `null`（等于「提交的不是合法 JSON」，交给 schema 判类型）。
 */
function jsonOf(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null
    } catch {
      return null
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return null
}

function transportOf(configuration: Record<string, unknown> | null): string | null {
  return configuration === null ? null : textOrNull(configuration['transport'])
}

/** `status` 在写侧是 number（`legacyBodyInt`），库里读回来可能是 string（sql.js）。 */
function statusOf(value: unknown): number | null {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
