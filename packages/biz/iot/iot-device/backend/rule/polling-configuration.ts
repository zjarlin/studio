/**
 * 轮询采集配置的**静态判据**：`PollingConfigurationParser.parse` 加
 * `ReadPoint` / `ReadConfiguration` 两个构造器的全部 `require`。
 *
 * ## 为什么单独一个文件
 *
 * 这些判据一条都不碰库、不碰网络，只回答「这份 `configuration` 是不是一份能交给
 * 采集运行时的配置」。它们住在 JVM 的**三个类**里（解析器一段、两个值对象各一段），
 * 而在 TS 侧只是「一段按固定顺序跑的断言」—— 顺序是这个文件唯一容易被改坏的东西，
 * 所以判据与顺序写在同一处，由 `binding-write-rules.test.ts` 逐格钉住。
 *
 * ## 顺序来自反编译，不是猜的
 *
 * `PollingBindingValidator.validate`（`iot-driver-binding-jvm.jar`）：
 *
 * ```kotlin
 * if (config["transport"] != "POLLING") return
 * if (status != 1) return
 * require(capabilityKey.isNullOrBlank()) { "轮询采集通过连接地址选择协议，无需专有编解码能力" }
 * reader.validate(PollingConfigurationParser.parse(config))       // ← 本文件管 parse 这一段
 * if (!exists("SELECT 1 FROM iot_device WHERE id = ? AND deleted = 0", ownerNodeId))
 *     throw ValidationException("请选择有效设备")
 * ```
 *
 * `parse` 内部（`PollingConfigurationParser.parse` / `parse$lambda$2`）：
 *
 * ```kotlin
 * require(config.isObject && config["transport"]?.stringValue() == "POLLING") { "请选择轮询采集" }
 * val points = config["points"]
 * require(points != null && points.isArray) { "请配置采集点位" }
 * val connectionString = requiredText(config, "connectionString")   // isString && !isBlank，返回 trim()
 * val intervalMillis = integer(config, "intervalMillis", 5000)      // 缺键默认，非 isIntegralNumber 抛
 * val timeoutMillis = integer(config, "timeoutMillis", 5000)
 * val readPoints = points.map { parse$lambda$2(it) }                // ← 逐点，ReadPoint 构造在里层
 * ReadConfiguration(connectionString, readPoints, intervalMillis, timeoutMillis)
 * ```
 *
 * `parse$lambda$2`：`identifier` / `address` 走 `requiredText`（trim），`scale`
 * 走 `number(…, 1.0)`、`offset` 走 `number(…, 0.0)`，`unit` 是
 * `takeIf { it.isString }?.stringValue()`（不是字符串就当没给）。
 *
 * 于是**整个顺序**是：
 *
 * ```
 * points 是数组 → connectionString 非空 → intervalMillis 整数 → timeoutMillis 整数
 *   → 逐点（identifier 非空 → address 非空 → scale 数值 → offset 数值）
 *   → ReadPoint 三条（标识格式 / 地址 ≤512 / 倍率偏移有限）
 *   → ReadConfiguration 五条（≤2048 且含 :// / 周期区间 / 超时区间 / 点数 1~500 / 标识唯一）
 * ```
 *
 * ⚠️ 点位那一段（`ReadPoint` 三条）**先于** `ReadConfiguration` 五条 —— 因为
 * `points.map{}` 在构造实参时就已经跑完。实测支持：`identifier='温度'` +
 * `connectionString='x'`（不含 `://`）时 JVM 报的是「属性标识格式不合法」而不是
 * 「设备连接地址格式不合法」。
 *
 * ## 三条已知偏离（都不复制）
 *
 * 1. **整型判据**：Jackson 的 `isIntegralNumber()` 对 `5.0` 是 `false`，而
 *    `JSON.parse` 把 `5.0` 变成 `5`。于是「提交 `"intervalMillis": 5.0`」在 JVM 上是
 *    400 `intervalMillis 必须为整数`、在这里是「按 5 继续判」。请求体原文经过
 *    JS 那一刻两种写法已经分不开（与 `legacy-body.ts` 记着的那条同源）。
 * 2. **`reader.validate()` 那一层不做**：`IndustrialDeviceClient.validate` 是
 *    plc4x 的 `getDriverForUrl()` + 逐点 `prepareTag()`，对不认识的协议与坏地址
 *    抛的是 plc4x 自己的异常 —— JVM 上**漏成 500**（实测 `x://a`、`modbus-tcp://…`
 *    配 `address: 'r:1'` 都是 500 带 Java 栈）。那不是判据，是「校验器没接住
 *    worker 的活」。本仓的地址换算在 worker 侧（`runtime/address-converter.ts`），
 *    HTTP 进程不为一句地址语法去起协议栈。台账记「有意偏离」。
 * 3. **`1e400` 字面量**：Jackson 直接报 `Non-standard token 'Infinity'`（400，
 *    反序列化层）；`JSON.parse("1e400")` 得到 `Infinity`，于是这里落在
 *    `倍率和偏移必须是有限数值` 那一句（同样 400，文案不同）。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'

/** `ReadPoint` 的标识判据：字母或下划线开头，之后可含数字、点、连字符，总长 ≤100。 */
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/

/** `ReadConfiguration` 的边界值，全部来自 jar 里的常量（别按直觉改）。 */
const MAX_CONNECTION_TEXT = 2048
const MIN_INTERVAL_MILLIS = 1000
const MAX_INTERVAL_MILLIS_EXCLUSIVE = 86_400_001
const MIN_TIMEOUT_MILLIS = 500
const MAX_TIMEOUT_MILLIS_EXCLUSIVE = 60_001
const MAX_POINT_ADDRESS = 512
const MAX_POINTS = 500
const DEFAULT_INTERVAL_MILLIS = 5000
const DEFAULT_TIMEOUT_MILLIS = 5000

/** 一条已经过完 `ReadPoint` 三条判据的点位（形状与 Kotlin 的 `ReadPoint` 同构）。 */
interface PollingPoint {
  readonly identifier: string
  readonly address: string
  readonly scale: number
  readonly offset: number
  readonly unit: string | null
}

/** 一份已经过完全部静态判据的配置（形状与 Kotlin 的 `ReadConfiguration` 同构）。 */
export interface PollingConfiguration {
  readonly connectionString: string
  readonly points: readonly PollingPoint[]
  readonly intervalMillis: number
  readonly timeoutMillis: number
}

/**
 * 校验并取出轮询配置。抛 `platformError('validation', …)` 即 400，文案逐字对齐 JVM。
 *
 * 调用的前提是「`transport === 'POLLING'`」已经由调用方判过（`parse` 的第一条
 * `require` 是这一件）——这里不再重判一次，否则同一个语义会有两处判据。
 */
export function parsePollingConfiguration(configuration: Readonly<Record<string, unknown>>): PollingConfiguration {
  const points = configuration['points']
  if (!Array.isArray(points)) throw platformError('validation', '请配置采集点位')
  const connectionString = requiredText(configuration, 'connectionString')
  const intervalMillis = integral(configuration, 'intervalMillis', DEFAULT_INTERVAL_MILLIS)
  const timeoutMillis = integral(configuration, 'timeoutMillis', DEFAULT_TIMEOUT_MILLIS)

  // `points.map { parse$lambda$2(it) }`：任何一条点位不合格，都不会走到下面的
  // `ReadConfiguration` 五条。所以点位的三条判据必须留在这一层，不能挪到后面。
  const parsed = points.map(readPointOf)

  // ---- ReadConfiguration 的五条 `require`（顺序固定） ----
  if (connectionString.length > MAX_CONNECTION_TEXT || !connectionString.includes('://')) {
    throw platformError('validation', '设备连接地址格式不合法')
  }
  if (intervalMillis < MIN_INTERVAL_MILLIS || intervalMillis >= MAX_INTERVAL_MILLIS_EXCLUSIVE) {
    throw platformError('validation', '采集周期须为 1 秒至 24 小时')
  }
  if (timeoutMillis < MIN_TIMEOUT_MILLIS || timeoutMillis >= MAX_TIMEOUT_MILLIS_EXCLUSIVE) {
    throw platformError('validation', '读取超时须为 0.5 至 60 秒')
  }
  if (parsed.length < 1 || parsed.length >= MAX_POINTS + 1) {
    throw platformError('validation', '每个连接须配置 1 至 500 个点位')
  }
  // `points.map { it.identifier }.distinct().size == points.size`
  if (new Set(parsed.map((point) => point.identifier)).size !== parsed.length) {
    throw platformError('validation', '属性标识不能重复')
  }
  return { connectionString, points: parsed, intervalMillis, timeoutMillis }
}

/**
 * `parse$lambda$2` + `ReadPoint` 的四件事。
 *
 * 顺序：`checkNotNull(point)`（JSON `null` 会变成 `NullNode`，所以那一格报的是
 * 下面第一条而非 NPE）→ `identifier` → `address` → `scale` → `offset` → `unit`
 * → `ReadPoint` 的标识格式 / 地址长度 / 有限数值。
 */
function readPointOf(point: unknown): PollingPoint {
  // Kotlin 的 `checkNotNull` 只挡真 null；JSON 的 `null` 在这一层是 `NullNode`，
  // 于是 `requiredText` 拿不到字符串、报「identifier 不能为空」（实测两侧一致）。
  if (typeof point !== 'object' || point === null) {
    throw platformError('validation', 'identifier 不能为空')
  }
  const record = point as Readonly<Record<string, unknown>>
  const identifier = requiredText(record, 'identifier')
  const address = requiredText(record, 'address')
  const scale = numeric(record, 'scale', 1)
  const offset = numeric(record, 'offset', 0)
  const unit = typeof record['unit'] === 'string' ? record['unit'] : null

  if (!IDENTIFIER_PATTERN.test(identifier)) {
    throw platformError('validation', `属性标识格式不合法: ${identifier}`)
  }
  if (address.length === 0 || address.length > MAX_POINT_ADDRESS) {
    // 空串在这里是**不可达**的：`requiredText` 已经拦过一次。留着是因为这一句
    // 在 Kotlin 里同时管两件事（非空 + 长度），少写一半会让 512 那格漏过去。
    throw platformError('validation', '点位地址不能为空且不能超过 512 字符')
  }
  if (!Number.isFinite(scale) || !Number.isFinite(offset)) {
    throw platformError('validation', '倍率和偏移必须是有限数值')
  }
  return { identifier, address, scale, offset, unit }
}

/** `requiredText`：不是字符串或全空白 -> 缺；否则**trim 后**返回（Kotlin 的 `trim()`）。 */
function requiredText(values: Readonly<Record<string, unknown>>, name: string): string {
  const value = values[name]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('validation', `${name} 不能为空`)
  }
  return value.trim()
}

/** `integer`：缺键取默认值；不是整数抛（`isIntegralNumber()` 的语义见文件头偏离 1）。 */
function integral(values: Readonly<Record<string, unknown>>, name: string, fallback: number): number {
  const value = values[name]
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw platformError('validation', `${name} 必须为整数`)
  }
  return value
}

/** `number`：缺键取默认值；不是数值抛（`isNumber()` 对 `null` / 布尔都是 false）。 */
function numeric(values: Readonly<Record<string, unknown>>, name: string, fallback: number): number {
  const value = values[name]
  if (value === undefined) return fallback
  if (typeof value !== 'number') {
    throw platformError('validation', `${name} 必须为数值`)
  }
  return value
}
