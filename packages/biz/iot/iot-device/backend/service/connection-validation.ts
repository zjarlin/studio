/**
 * 保存期现场连接校验：Kotlin `AssemblyWriter.save()` 里的
 * 「驱动/协议匹配 + 地址离线准备」。
 *
 * ## 与 JVM 对齐的执行条件
 *
 * 字节码 `AssemblyWriter.save(Connection, …)` 的 `963..1001` 段是：
 *
 * ```text
 * if (!(enabled && connection.enabled && protocol?.code != protocolCode)) 放行
 * else 抛 驱动未安装或协议不匹配：<连接名>
 * ```
 *
 * 也就是说：**只有装配启用且该连接启用**时才比较协议码；停用草稿完全跳过这一段。
 * 比较通过（或目录里没有同 `driverId` 的声明）后，同样在这两个条件下才把绑定到该
 * 连接的**属性读写地址**交给 `client.validate()`。
 *
 * 两个条件相同，所以本文件只暴露一个入口 {@link validateConnection}，由调用方在
 * 「装配启用 + 连接启用」时调用。分两层反而会造出 JVM 没有的行为：停用草稿里的
 * 错协议码被拒绝，导致现场改配置必须先启用再保存。
 *
 * ## 与 JVM 的边界
 *
 * - `client.validate()` **不建网络连接**：`getDriverForUrl()` 只按 URL 选驱动，
 *   `prepareTag()` 只解析地址。真实建链、读写、重连属于采集 worker。
 * - `PlcNotImplementedException` 在 JVM 里被显式忽略（`prepareTag()` 对不支持的
 *   地址放行）。TS 的 `convertPlc4xAddress()` 对未实现协议直接抛错，因此这里只对
 *   **已实现**的 plc4x 协议做地址准备，未实现的按「驱动不可用」拒绝 —— 与 JVM
 *   协议注册表一致：没注册的协议在 `protocols()` 里本来就缺席。
 * - JVM 只把**属性读写地址**交给 `validate()`；动作与事件地址由下游会话在调用/建订时
 *   解析。TS 保持同一边界，避免保存期比 JVM 更严。
 */
import { businessError } from '@zjarlin/system-api/backend'
import { allDrivers, builtinDriverDescriptors, connectionSupportsEvents } from '@zjarlin/iot-driver-ui/backend/catalog'
import { mqttEventSelectionOf, parseBrokerSettings, parseTopicAddress } from '@zjarlin/mqtt-ts/shared'
import { parseCommandAddress, parseIec104Connection, parseIoa } from '@zjarlin/iec104-ts/shared'
import { parseNodeId } from '@zjarlin/opcua-ts/backend'
import { opcUaEventBrowsePath, parseOpcUaConnection } from '@zjarlin/opcua-ts/shared'
import { connectionOptionsOf, resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { normalizeProtocolName } from '@zjarlin/plc4x-ts/shared'
import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { RuntimeDriverShape } from '@zjarlin/iot-driver-ui/backend/mapping'
import { loadDriverSource } from '@zjarlin/plc4x-ts'
import type { PlcDriver } from '@zjarlin/plc4x-ts'
import { pointToPlcTag } from '../runtime/address-converter.ts'
import type {
  AssemblyConfiguration,
  ConnectionConfiguration,
  EventBinding,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import type { AssemblyPlan } from './assembly-plan.ts'
import { isFiniteDecimalValue } from '../runtime/condition-events.ts'
import {
  eventConditionOf,
  eventSubscriptionOf,
  isEventConditionOperator,
  isOrderedEventConditionOperator,
} from '../../shared/event-binding.ts'
import type { RuntimeDriverSource } from '../../shared/runtime-driver.ts'

/**
 * 运行期源码驱动的保存期校验输入。
 *
 * 源码不在这里重新执行 —— 启用的驱动在 HTTP 进程也已经装过一次，保存时用的是
 * 同一份**装载结果**。只传声明会让 `convertAddress()` 缺席：连接串能过，点位地址
 * 却按内置静态语法换算，症状是「自定义驱动的地址保存成功、采集全部 bad」。
 */
export interface RuntimeDriverValidationEntry {
  readonly protocol: string
  readonly driver: PlcDriver
  readonly shape: RuntimeDriverShape
}

/**
 * 把已启用的源码驱动装载成保存期可用的条目。
 *
 * 失败的一条只从集合里消失；若某条启用连接恰好用到它，下面的 `validateConnection()`
 * 会如实报「驱动未安装」。不能因为另一条坏源码让整份配置无法保存。
 */
export async function loadRuntimeDriverValidators(
  sources: readonly RuntimeDriverSource[],
): Promise<readonly RuntimeDriverValidationEntry[]> {
  const entries: RuntimeDriverValidationEntry[] = []
  for (const item of sources) {
    try {
      const loaded = await loadDriverSource(item.source, {
        filename: `runtime-driver-${item.protocol}-v${item.version}.ts`,
      })
      if (loaded.driver.protocol !== item.protocol) continue
      entries.push({
        protocol: item.protocol,
        driver: loaded.driver,
        shape: {
          protocol: loaded.descriptor.protocol,
          transportKind: loaded.descriptor.transportKind,
          ...(loaded.descriptor.defaultPort === undefined
            ? {}
            : { defaultPort: loaded.descriptor.defaultPort }),
          defaultDataFormat: loaded.descriptor.defaultDataFormat,
          connectionParameters: loaded.descriptor.connectionParameters,
          supportsAuth: loaded.descriptor.supportsAuth,
        },
      })
    } catch {
      // 采集 worker 会用同一份源码重试并写告警；保存路径不能让坏草稿挡住其它配置。
    }
  }
  return entries
}

/**
 * 一条启用连接的全部离线检查：
 *
 * 1. 目录里存在同 `driverId` 的声明时，`protocolCode` 必须等于它的 `code`
 *    （JVM `Intrinsics.areEqual` 比较，大小写不归一）；
 * 2. 按 `driverId` 选协议族，把绑定到该连接的属性读写地址交给协议解析器。
 *
 * 调用方必须保证「整份装配启用」且「该连接启用」—— 与 JVM 同一条件。
 * 不建网络连接。
 */
export function validateConnection(
  connection: ConnectionConfiguration,
  plan: AssemblyPlan,
  runtimeDrivers: readonly RuntimeDriverValidationEntry[] = [],
): void {
  const driverId = String(connection.driverId ?? '').trim()
  const protocolCode = String(connection.protocolCode ?? '').trim()

  // JVM 的 `protocols().associateBy { it.driverId }[driverId]`；查不到时比较放行，
  // 由下面的协议族分派报「驱动未安装」。目录声明缺失不等于驱动已安装，只是这一步
  // 没有可比对的 code。
  //
  // 运行期驱动的目录项要先进来：它们不在静态 `allDrivers()` 里，按 driverId
  // （`plc4x:<protocol>`）查不到时会跳过协议码比较，之后又按内置协议表报错 ——
  // 用户看到的仍是「驱动未安装」，即使刚在矩阵里启用了它。
  const runtime = runtimeDrivers.find((item) =>
    driverId === `plc4x:${item.protocol}` || normalizeProtocolName(driverId) === item.protocol)
  const driver = runtime === undefined
    ? allDrivers().find((item) => item.driverId === driverId)
    : {
        driverId,
        code: runtime.protocol,
      }
  // 存量装配里 driverId / protocolCode 可能还是 `plc4x:s7` / `s7`：
  // 合并后规范名是 `siemens-s7-200smart`，比较必须走同一份归一，
  // 否则升级后第一次保存旧连接就会被判成「协议不匹配」。
  const sameProtocol = (left: string, right: string): boolean =>
    normalizeProtocolName(left) === normalizeProtocolName(right)
  if (driver !== undefined && !sameProtocol(driver.code, protocolCode)) {
    throw businessError(400, `驱动未安装或协议不匹配：${connection.name}`)
  }

  if (driverId === 'mqtt') {
    validateMqtt(connection, plan)
    return
  }
  if (driverId === 'opcua') {
    validateOpcUa(connection, plan)
    return
  }
  if (isIec104(connection)) {
    // 104 不经过 plc4x：它是订阅型（子站主动上送），连接串与点位地址都由
    // `@zjarlin/iec104-ts/shared` 解析。放在 plc4x 分支之前，否则会被
    // `NOT_IMPLEMENTED` 的旧口径报成「驱动未安装」。
    validateIec104(connection, plan)
    return
  }

  // plc4x 家族：连接串本身要能被驱动解析（不建链），绑定到该连接的属性读写地址要能换算。
  let protocol: string
  try {
    protocol = resolvePlcDriver(
      driverId,
      protocolCode,
      undefined,
      runtimeDrivers.map((item) => item.protocol),
    ).protocol
  } catch {
    throw businessError(400, `驱动未安装或协议不匹配：${connection.name}`)
  }
  const runtimeDriver = runtimeDrivers.find((item) => item.protocol === protocol)
  try {
    connectionOptionsOf(connection, runtimeDrivers.map((item) => item.shape))
  } catch (error) {
    // 连接串/参数错是另一类问题，保留解析器原文：把它报成「驱动未安装」会让运维
    // 去查驱动目录，而真正要改的是 URL。
    throw businessError(400, errorMessage(error))
  }
  for (const point of propertiesOf(plan, connection)) {
    // JVM 把一个属性的读写地址都塞进 `DeviceAddress` 列表：`key.read` / `key.write`
    // 各自 `prepareTag()`，读地址合法不能替写地址放行。空地址不进列表
    // （字节码 `listOfNotNull`），这里逐方向判。
    for (const direction of ['read', 'write'] as const) {
      const address = direction === 'read' ? point.readAddress : point.writeAddress
      if (!hasText(address)) continue
      try {
        if (runtimeDriver?.driver.convertAddress === undefined) {
          pointToPlcTag(
            direction === 'read'
              ? { key: point.key, readAddress: address }
              : { key: point.key, writeAddress: address },
            protocol,
            direction,
          )
        } else {
          runtimeDriver.driver.convertAddress(address, direction)
        }
      } catch (error) {
        throw businessError(400, errorMessage(error))
      }
    }
  }
}

const IEC104_DRIVER_IDS = new Set([
  'iec-60870-5-104',
  'plc4x:iec-60870-5-104',
  'iec104',
  'iec_60870_5_104',
  'iec-104',
])

/** 这条连接是否归 104 客户端（三种 driverId 写法都认，见 `createIec104DeviceClient`）。 */
function isIec104(connection: ConnectionConfiguration): boolean {
  const driverId = String(connection.driverId ?? '').trim().toLowerCase()
  const protocolCode = String(connection.protocolCode ?? '').trim().toLowerCase()
  return IEC104_DRIVER_IDS.has(driverId) || IEC104_DRIVER_IDS.has(protocolCode)
}

/**
 * 104 的离线检查：连接串（含 t1..t3、公共地址）、读地址的 IOA、写地址的命令类型。
 *
 * 与 JVM 同边界——不建链。读写分开判：读地址是 IOA（`3001` / `1/4001`），写地址
 * 必须写清命令类型（`45/6001` 单点遥控、`46/6002` 双点遥控、`50/6101` 设定值、
 * `103/0` 时钟同步）。把遥测地址直接填进写地址是最常见的一种错，放行只会让
 * 运维以为「配了就能控」，真正下发时才失败。
 */
function validateIec104(connection: ConnectionConfiguration, plan: AssemblyPlan): void {
  try {
    // 只解析不建链：公共地址、k/w、t1..t3 在保存期就报错。
    parseIec104Connection(connection.connectionString, connection.timeoutMillis)
  } catch (error) {
    throw businessError(400, errorMessage(error))
  }
  for (const point of propertiesOf(plan, connection)) {
    for (const direction of ['read', 'write'] as const) {
      const address = direction === 'read' ? point.readAddress : point.writeAddress
      if (!hasText(address)) continue
      try {
        if (direction === 'write') parseCommandAddress(address)
        else parseIoa(address)
      } catch (error) {
        throw businessError(400, `${point.key}：${errorMessage(error)}`)
      }
    }
  }
}

/**
 * 原生事件绑定的连接能力检查。
 *
 * 前端新建事件时按目录 `EVENTS` 过滤连接，但 HTTP 直调仍可以把一条原生订阅
 * 挂到 plc4x 连接上。worker 只会在启动后告警并永久跳过，页面却显示保存成功。
 * 判据与 `CollectionWorker` 的 `devices.supportsEvents()` 同义：连接对应的协议
 * 必须声明结构化事件通道。条件事件只读属性，不走这里。
 */
export function validateEventConnections(
  configuration: Pick<AssemblyConfiguration, 'connections' | 'events'>,
  descriptors: readonly PlcDriverDescriptor[] = builtinDriverDescriptors(),
): void {
  for (const event of configuration.events) {
    // 存量行可能把可空字段写成 `null`；统一按共享归一化判「没有原生订阅」，
    // 否则一条合法条件事件会被误当作原生事件去做协议能力检查。
    if (eventSubscriptionOf(event) === undefined) continue
    const connection = configuration.connections.find(
      (item) => item.id === event.connectionId || item.name === event.connectionId,
    )
    // 连接不存在由计划编译与连接映射先行拒绝；这里只判能力，避免换掉已有文案。
    if (connection === undefined) continue
    if (!connectionSupportsEvents(connection, descriptors)) {
      throw businessError(400, `连接协议不支持原生事件：${event.key}`)
    }
  }
}

/** 类型筛选必须是合法字符串列表；具体协议能否使用由连接分支继续判断。 */
function assertEventTypeSelection(event: EventBinding): void {
  const subscription = event.subscription
  if (subscription === null || typeof subscription !== 'object' || Array.isArray(subscription)) return
  const eventTypes = (subscription as { readonly eventTypes?: unknown }).eventTypes
  if (eventTypes === undefined || eventTypes === null) return
  if (!Array.isArray(eventTypes) || !eventTypes.every((item) => typeof item === 'string')) {
    throw businessError(400, `事件类型必须是字符串数组：${event.key}`)
  }
  if (eventTypes.some((item) => item.trim() === '')) {
    throw businessError(400, `事件类型不能为空：${event.key}`)
  }
}

/**
 * 启用装配的事件绑定形状检查。
 *
 * 完整计划编译只在「有本体模型或至少一个组件」时运行；只有私有能力的启用装配
 * 会绕过它。worker 却仍按 `configuration` 建订阅或轮询条件，于是无触发方式、
 * 越界周期、缺失连接、未知操作符这类配置会保存成功，再在运行期被跳过或停掉。
 * 本函数只覆盖事件本身，不改动全量计划校验与停用草稿的既有语义。
 */
export function validateEnabledEventBindings(
  configuration: Pick<AssemblyConfiguration, 'connections' | 'properties' | 'events'>,
): void {
  const connections = configuration.connections ?? []
  const properties = configuration.properties ?? []
  for (const event of configuration.events ?? []) {
    assertEventTypeSelection(event)
    const subscription = eventSubscriptionOf(event)
    const condition = eventConditionOf(event)
    // 原生订阅与触发条件必须二选一，且可空字段写成 `null` / 数组时不能算被选中。
    if ((subscription === undefined) === (condition === undefined)) {
      throw businessError(400, '事件必须选择原生订阅或触发条件')
    }
    if (
      !Number.isFinite(event.intervalMillis)
      || event.intervalMillis < 100
      || event.intervalMillis > 86_400_000
    ) {
      throw businessError(400, '事件观察周期不合法')
    }
    if (subscription !== undefined) {
      if (!hasText(subscription.address)) {
        throw businessError(400, `事件源地址不能为空：${event.key}`)
      }
      const connection = connections.find(
        (item) => item.id === event.connectionId || item.name === event.connectionId,
      )
      if (connection === undefined) throw businessError(400, '事件连接不存在')
      // 停用连接不会进入 worker 的连接表，订阅型事件只能在启用连接上成立。
      if (connection.enabled !== true) throw businessError(400, `事件连接未启用：${event.key}`)
      const eventTypes = subscription.eventTypes ?? []
      // MQTT 的主题与字段归一化同时发生在建订前；保存期复用同一份判据，
      // 避免空字段、非法 JSON Pointer 或父子路径冲突保存成功、运行期才静默失败。
      if (isMqttConnection(connection)) {
        if (eventTypes.length > 0) {
          throw businessError(400, `MQTT 事件订阅不支持事件类型筛选：${event.key}`)
        }
        try {
          mqttEventSelectionOf(subscription.address, subscription.fields)
        } catch (error) {
          throw businessError(400, `MQTT 事件订阅不合法：${event.key}，${errorMessage(error)}`)
        }
      }
      if (isOpcUaConnection(connection)) {
        try {
          // 事件源就是 EventNotifier 的 NodeId。与属性地址共用同一个纯解析器，
          // 非法值必须在保存期拒绝，不能留给 worker 每轮退避重试。
          parseNodeId(subscription.address)
          for (const field of subscription.fields) opcUaEventBrowsePath(field)
          for (const eventType of eventTypes) parseNodeId(eventType)
        } catch (error) {
          throw businessError(400, `OPC UA 事件订阅不合法：${event.key}，${errorMessage(error)}`)
        }
      }
      continue
    }
    if (condition === undefined) continue
    const point = properties.find((item) => item.key === condition.propertyKey)
    if (point === undefined || !hasText(point.readAddress)) {
      throw businessError(400, '条件引用的属性不可读')
    }
    const pointConnection = connections.find(
      (item) => item.id === point.connectionId || item.name === point.connectionId,
    )
    if (pointConnection === undefined) {
      throw businessError(400, '条件引用的属性连接不存在')
    }
    // 条件读取与轮询共用 worker 的启用连接表，停用连接上的点位不会被读取。
    if (pointConnection.enabled !== true) {
      throw businessError(400, `条件引用的属性连接未启用：${event.key}`)
    }
    // 操作符与阈值必须能在运行期真正比较；未知操作符会让绑定在第一条样本上退出。
    if (!isEventConditionOperator(condition.operator)) {
      throw businessError(400, `事件比较操作符不合法：${event.key}`)
    }
    if (
      isOrderedEventConditionOperator(condition.operator)
      && !isFiniteDecimalValue(condition.value)
    ) {
      throw businessError(400, `大小比较条件仅适用于有限数值：${event.key}`)
    }
  }
}

/** 与设备客户端分派同一口径：MQTT 连接以 driverId 为主，协议码作兼容。 */
function isMqttConnection(connection: ConnectionConfiguration): boolean {
  return String(connection.driverId ?? '').trim().toLowerCase() === 'mqtt'
    || String(connection.protocolCode ?? '').trim().toLowerCase() === 'mqtt'
}

/** OPC UA 同样以 driverId 为主，协议码作为兼容入口。 */
function isOpcUaConnection(connection: ConnectionConfiguration): boolean {
  return String(connection.driverId ?? '').trim().toLowerCase() === 'opcua'
    || String(connection.protocolCode ?? '').trim().toLowerCase() === 'opcua'
}

function validateMqtt(
  connection: ConnectionConfiguration,
  plan: AssemblyPlan,
): void {
  // `parseBrokerSettings()` 自己按 driverId 判 MQTT（与 JVM 的 `BrokerSettings`
  // 一致）。协议码比较已在 `validateConnection()` 按目录声明做完；这里不再造
  // 第二套大小写规则。
  try {
    parseBrokerSettings(connection)
  } catch (error) {
    throw businessError(400, errorMessage(error))
  }
  for (const point of propertiesOf(plan, connection)) {
    for (const raw of [point.readAddress, point.writeAddress]) {
      if (!hasText(raw)) continue
      try {
        parseTopicAddress(raw)
      } catch (error) {
        throw businessError(400, errorMessage(error))
      }
    }
  }
}

function validateOpcUa(
  connection: ConnectionConfiguration,
  plan: AssemblyPlan,
): void {
  // 与 JVM 的 `NodeDeviceClient.validate()` 一致：只要求 `driverId == "opcua"`，
  // 协议码比较由调用方按目录声明完成。
  try {
    parseOpcUaConnection(connection.connectionString, connection.timeoutMillis)
  } catch (error) {
    throw businessError(400, errorMessage(error))
  }
  for (const point of propertiesOf(plan, connection)) {
    for (const raw of [point.readAddress, point.writeAddress]) {
      if (!hasText(raw)) continue
      try {
        // 与 `OpcUaSession` 的读取路径同一个解析器：非法 NodeId 在保存期就报。
        parseNodeId(raw)
      } catch (error) {
        throw businessError(400, errorMessage(error))
      }
    }
  }
}

/** 绑定到一条连接上的属性（JVM `DevicePlan.configuration.properties` 的过滤方式）。 */
function propertiesOf(
  plan: AssemblyPlan,
  connection: ConnectionConfiguration,
): readonly PropertyConfiguration[] {
  const connectionId = connection.id ?? ''
  if (connectionId === '') return []
  return (plan.configuration.properties ?? []).filter(
    (point) => (point.connectionId ?? '') === connectionId,
  )
}

function hasText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
