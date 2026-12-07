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
import { allDrivers, connectionSupportsEvents } from '@zjarlin/iot-driver-ui/backend/catalog'
import { parseBrokerSettings, parseTopicAddress } from '@zjarlin/mqtt-ts/shared'
import { parseNodeId } from '@zjarlin/opcua-ts/backend'
import { parseOpcUaConnection } from '@zjarlin/opcua-ts/shared'
import { connectionOptionsOf, resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { pointToPlcTag } from '../runtime/address-converter.ts'
import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type {
  AssemblyConfiguration,
  ConnectionConfiguration,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import type { AssemblyPlan } from './assembly-plan.ts'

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
): void {
  const driverId = String(connection.driverId ?? '').trim()
  const protocolCode = String(connection.protocolCode ?? '').trim()

  // JVM 的 `protocols().associateBy { it.driverId }[driverId]`；查不到时比较放行，
  // 由下面的协议族分派报「驱动未安装」。目录声明缺失不等于驱动已安装，只是这一步
  // 没有可比对的 code。
  const driver = allDrivers().find((item) => item.driverId === driverId)
  if (driver !== undefined && driver.code !== protocolCode) {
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

  // plc4x 家族：连接串本身要能被驱动解析（不建链），绑定到该连接的属性读写地址要能换算。
  let protocol: string
  try {
    protocol = resolvePlcDriver(driverId, protocolCode).protocol
  } catch {
    throw businessError(400, `驱动未安装或协议不匹配：${connection.name}`)
  }
  try {
    connectionOptionsOf(connection)
  } catch (error) {
    // 连接串/参数错是另一类问题，保留解析器原文：把它报成「驱动未安装」会让运维
    // 去查驱动目录，而真正要改的是 URL。
    throw businessError(400, errorMessage(error))
  }
  for (const point of propertiesOf(plan, connection)) {
    // JVM 把一个属性的读写地址都塞进 `DeviceAddress` 列表：`key.read` / `key.write`
    // 各自 `prepareTag()`，读地址合法不能替写地址放行。空地址不进列表
    // （字节码 `listOfNotNull`），这里逐方向判。
    if (hasText(point.readAddress)) {
      try {
        pointToPlcTag({ key: point.key, readAddress: point.readAddress }, protocol, 'read')
      } catch (error) {
        throw businessError(400, errorMessage(error))
      }
    }
    if (hasText(point.writeAddress)) {
      try {
        pointToPlcTag({ key: point.key, writeAddress: point.writeAddress }, protocol, 'write')
      } catch (error) {
        throw businessError(400, errorMessage(error))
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
  descriptors?: readonly PlcDriverDescriptor[],
): void {
  for (const event of configuration.events) {
    if (event.subscription === undefined) continue
    const connection = configuration.connections.find(
      (item) => item.id === event.connectionId || item.name === event.connectionId,
    )
    // 连接不存在由计划编译与连接映射先行拒绝；这里只判能力，避免换掉已有文案。
    if (connection === undefined) continue
    // 不传声明表时用目录的静态快照；带运行期源码驱动的调用方传入合并结果。
    const supportsEvents = descriptors === undefined
      ? connectionSupportsEvents(connection)
      : connectionSupportsEvents(connection, descriptors)
    if (!supportsEvents) {
      throw businessError(400, `连接协议不支持原生事件：${event.key}`)
    }
  }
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
