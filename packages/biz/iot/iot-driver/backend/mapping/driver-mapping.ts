/**
 * 平台驱动标识 → plc4x-ts 协议 / 连接参数。
 *
 * 三套口径必须在这里收敛（缺一就会把所有点位读成另一种设备）：
 * 1. 前端驱动目录的 `driverId`：`plc4x:s7`、`plc4x:modbus-tcp`、`modbus-strict`…；
 * 2. 协议接入能力的 `capabilityKey`：`S7`、`MODBUS_TCP`…；
 * 3. plc4x-ts 自己的协议名：`siemens-s7`、`modbus-tcp`、`omron-fins-tcp`…
 *
 * 只映射**有十足把握**的协议。OPC UA / IEC 60870 / SLMP / AB 在 plc4x-ts 中没有
 * 实现，宁可抛 UnsupportedDriverError，也不能悄悄套到相近驱动上。MQTT 已由
 * `@zjarlin/mqtt-ts` 的独立协议包接入，不走本文件的 plc4x 映射。
 *
 * 连接串是 Kotlin `DeviceConnection.connectionString` 的 PLC4X URL，形如：
 * - `s7:cotp://127.0.0.1:102?cotp.remote-rack=0&cotp.remote-slot=1`
 * - `modbus-tcp:tcp://127.0.0.1:502?default-unit-identifier=1`
 * - `modbus-rtu:serial:///dev/ttyUSB0?serial.baud-rate=9600&default-unit-identifier=1`
 *
 * **URL 本身不在这里解析**：解析、未知参数策略、强类型校验、别名归并全部在
 * `@zjarlin/plc4x-ts/shared` 的 `parsePlcUri()` 里（一份实现，宿主与库共用）。
 * 本文件只负责「平台 driverId / protocolCode → 协议名」这一件事 —— 那是平台的词汇，
 * 库里不该知道。上一版在这里手写了一份 URL 解析，于是「库里认 `unit-id`、
 * 平台认 `default-unit-identifier`」这类漂移只能靠人对齐。
 */
import { BUILTIN_DRIVERS } from '@zjarlin/plc4x-ts'
import { parsePlcDataFormat, parsePlcUri, parsePlcUriShape } from '@zjarlin/plc4x-ts/shared'
import type { PlcConnectOptionsInput } from '@zjarlin/plc4x-ts/shared'
import type { PlcConnectionSpec } from '../../shared/connection-spec.ts'

/** 与 plc4x-ts `BUILTIN_DRIVERS` 的协议名一一对应。 */
export const PLC4X_PROTOCOLS = [
  'modbus-tcp',
  'modbus-udp',
  'modbus-rtu',
  'modbus-rtu-over-tcp',
  'modbus-ascii',
  'modbus-ascii-over-tcp',
  'siemens-s7',
  'siemens-s7-200smart',
  'melsec-mc-tcp',
  'melsec-mc-udp',
  'melsec-mc-ascii-tcp',
  'melsec-mc-ascii-udp',
  'omron-fins-tcp',
  'omron-fins-udp',
  'ge-srtp',
] as const

export type PlcProtocol = (typeof PLC4X_PROTOCOLS)[number]

/** 只列能无损换算的别名；`plc4x:` 前缀与大小写在下方的归一化里处理。 */
const ALIASES: Readonly<Record<string, PlcProtocol>> = {
  s7: 'siemens-s7',
  siemens: 'siemens-s7',
  's7-200smart': 'siemens-s7-200smart',
  's7-200-smart': 'siemens-s7-200smart',
  'modbus-tcp': 'modbus-tcp',
  'modbus-rtu': 'modbus-rtu',
  'modbus-udp': 'modbus-udp',
  'modbus-ascii': 'modbus-ascii',
  melsec: 'melsec-mc-tcp',
  'mc-tcp': 'melsec-mc-tcp',
  'mc-udp': 'melsec-mc-udp',
  'mc-ascii-tcp': 'melsec-mc-ascii-tcp',
  'mc-ascii-udp': 'melsec-mc-ascii-udp',
  'ge-srtp': 'ge-srtp',
}


/** 明确告知哪些协议没实现，避免运维以为「配了就能采」。 */
const NOT_IMPLEMENTED = [
  'opcua',
  'iec-60870-5-104',
  'slmp',
  'ab-eth',
  'eip',
  'logix',
  'custom-tcp',
  'custom-udp',
  'modbus-strict',
  'http-json',
  'bacnet',
  'dlt645',
]

export class UnsupportedDriverError extends Error {
  readonly code = 'UNSUPPORTED_DRIVER'

  constructor(driverId: string, reason?: string) {
    super(reason ?? `驱动 ${driverId || '(空)'} 没有可用的 plc4x-ts 实现；当前支持：${PLC4X_PROTOCOLS.join(' / ')}`)
    this.name = 'UnsupportedDriverError'
  }
}

export interface ResolvedDriver {
  readonly driverId: string
  readonly protocol: PlcProtocol
}

/** 平台 driverId / protocolCode → plc4x-ts 协议名。 */
export function resolvePlcDriver(
  driverId: string,
  protocolCode?: string | null,
  transportHint?: 'tcp' | 'udp' | 'serial',
): ResolvedDriver {
  const raw = (driverId || protocolCode || '').trim()
  const key = raw.toLowerCase().replace(/^plc4x:/, '').replace(/[\s-]+/g, '_')
  if (key === 'fins') {
    return {
      driverId: raw,
      protocol: transportHint === 'udp' ? 'omron-fins-udp' : 'omron-fins-tcp',
    }
  }
  const canonical = key.replace(/_/g, '-')
  const alias = ALIASES[canonical] ?? ALIASES[key]
  if (alias !== undefined) return { driverId: raw, protocol: alias }
  if ((PLC4X_PROTOCOLS as readonly string[]).includes(canonical)) {
    return { driverId: raw, protocol: canonical as PlcProtocol }
  }
  if (NOT_IMPLEMENTED.includes(key) || NOT_IMPLEMENTED.includes(canonical)) {
    throw new UnsupportedDriverError(raw, `驱动 ${raw || '(空)'} 的协议实现尚未迁到 TS（未实现：${NOT_IMPLEMENTED.join(' / ')}）`)
  }
  throw new UnsupportedDriverError(raw)
}

/**
 * Kotlin / 前端的字节序名 → plc4x-ts 的 `ABCD/BADC/CDAB/DCBA` 记法。
 *
 * 换算表只有一份，在 `parsePlcDataFormat()`。这里保留导出是因为 `address-converter`
 * 还在用（平台点位地址里的 `{byte-order: 'LITTLE_ENDIAN'}` 是地址级覆盖），
 * 但实现必须走库，不能在本文件再抄一张表。
 */
export function byteOrderToFormat(
  value: string | null | undefined,
): 'ABCD' | 'BADC' | 'CDAB' | 'DCBA' | undefined {
  if (value === null || value === undefined || value.trim() === '') return undefined
  const format = parsePlcDataFormat(value)
  if (format === undefined) throw new Error(`未知的字节序：${value}`)
  return format
}

/**
 * `PlcConnectionSpec`（装配侧的 `ConnectionConfiguration` 是它的超集）→ plc4x-ts
 * 连接参数（不含点表，点表按设备装配动态生成）。
 *
 * 解析全部交给 `parsePlcUri()`（`unknown: 'collect'`）：数据库里的连接串来自 Kotlin
 * 时期，里面有本包尚未实现的参数，硬拒会让整台设备升级后直接采不到数。
 * 已识别的参数仍按库里的强类型规则校验 —— 宽松只作用于「不认识的键」。
 */
export function connectionOptionsOf(connection: PlcConnectionSpec): PlcConnectOptionsInput {
  // 先把平台词汇换成协议名：`plc4x:s7` / `MODBUS_TCP` / `fins` 都收敛到库里的协议名。
  const shape = parsePlcUriShape(connection.connectionString)
  const resolved = resolvePlcDriver(
    connection.driverId,
    connection.protocolCode,
    // 传输提示的两个来源都要看：**存量式**连接串把传输写在 scheme 第二段
    // （`fins:udp://…`），**规范式**把它写在协议名里（`omron-fins-udp://…`，shape.transport 为空）。
    // 只看前者的话，`driverId=fins` + `omron-fins-udp://…` 会被判成 TCP 并改写协议段 ——
    // 用户明明选了 UDP，跑起来却发 TCP 握手。
    transportOf(shape.transport) ?? impliedTransportOf(shape.protocol),
  )
  // 库里的连接串是**历史数据**：`driverId` 才是当前生效的驱动，串里的协议段可能已经过时
  // （用户改了驱动、串没跟着改；或 Kotlin 时期写的是别名）。以 `driverId` 为准改写协议段，
  // 其余部分一字不动 —— 这样「驱动一致、串里协议名旧」不会变成一条建链失败。
  const driver = driverOf(resolved.protocol)
  const uri =
    shape.protocol === resolved.protocol
      ? connection.connectionString
      : rebaseProtocol(connection.connectionString, resolved.protocol, driver.transportKind)
  const parsed = parsePlcUri(uri, driver, { unknown: 'collect' })
  const serial = parsed.options.serial
  // 超时的优先级沿用迁移前的口径：**连接串里的 `request-timeout-ms` 优先**，
  // 没写才用平台字段 `timeoutMillis`。反过来的话，现场为某个慢设备在连接串里
  // 单独放宽的超时会突然被页面默认值（3000）盖掉，表现为升级后开始零星超时。
  const timeoutMs =
    parsed.options.timeoutMs !== undefined && parsed.options.timeoutMs > 0
      ? parsed.options.timeoutMs
      : connection.timeoutMillis > 0
        ? Math.round(connection.timeoutMillis)
        : undefined

  // 目标在 `parsePlcUri()` 里已经校验过（TCP/UDP 必有 host、串口必有路径），
  // 这里再显式判一次只是为了类型收敛 —— 不用 `!` 断言，避免以后改解析逻辑时静默传 undefined。
  const target =
    parsed.serialPath === undefined
      ? hostTarget(parsed.host, parsed.port, parsed.protocol)
      : { serialPath: parsed.serialPath }

  return {
    name: connection.id ?? connection.name,
    driver: parsed.protocol,
    ...target,
    ...(parsed.station === undefined ? {} : { station: parsed.station }),
    ...(parsed.options.zeroBased === undefined ? {} : { zeroBased: parsed.options.zeroBased }),
    ...(parsed.options.dataFormat === undefined ? {} : { dataFormat: parsed.options.dataFormat }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(parsed.options.connectTimeoutMs === undefined
      ? {}
      : { connectTimeoutMs: parsed.options.connectTimeoutMs }),
    ...(parsed.options.reconnect === undefined ? {} : { reconnect: parsed.options.reconnect }),
    ...(serial === undefined
      ? {}
      : {
          baudRate: serial.baudRate,
          dataBits: serial.dataBits,
          stopBits: serial.stopBits,
          parity: serial.parity,
        }),
    // 协议自己的参数必须一路传到会话层：机架/槽位、网络号、PC 号、FINS 节点号
    // 全在这里。上一版把它们解析完就丢了，表现是「串里写了 rack=1，连上还是按 0 读」。
    // 值已按驱动声明强类型化（也含声明的默认值，与驱动的既有默认一致）。
    ...(Object.keys(parsed.protocolParams).length === 0
      ? {}
      : { protocolParams: parsed.protocolParams }),
    // 平台层透传（`ssh.*`）**不往这里塞**：TS 侧还没有 SSH 隧道传输包装，塞进去只会让
    // 驱动收到自己看不懂的键（静默无效，还污染日志）。原文仍在
    // `connection.connectionString` 里，等传输包装落地时由它取。
    // 同理 `parsed.ignored`（Kotlin 遗留、本包未实现）也只是解析放行，
    // 行为上等于「这条连接不按那个参数工作」—— 升级清单里要逐条核对。
  }
}

/** 网络目标；缺 host/port 属于解析器的契约被破坏，宁可当场报错也不发一条注定失败的帧。 */
function hostTarget(
  host: string | undefined,
  port: number | undefined,
  protocol: string,
): { host: string; port: number } {
  if (host === undefined || port === undefined) {
    throw new Error(`协议 ${protocol} 的连接串缺少主机或端口`)
  }
  return { host, port }
}

/**
 * 只替换 URI 的协议段（以及两段式写法里的传输段），其余原样保留。
 *
 * 为什么传输段也要换：`modbus-udp:udp://…` 把驱动改成 Modbus TCP 之后，
 * 串里的 `udp` 会让「传输与驱动不一致」的校验直接拒掉这条连接 ——
 * 而用户的操作明明是「换了驱动」，不是「配错了传输」。
 * 驱动是权威：它的 `transportKind` 决定第二段。
 *
 * 不用 `formatPlcUri()` 重建：那会丢掉本层不认识的参数（`avoid-byte-counts` 之类），
 * 而下一次写回数据库时这些参数还得在。
 */
function rebaseProtocol(uri: string, protocol: string, transport: string): string {
  const trimmed = uri.trim()
  const prefix = /^([A-Za-z][\w.-]*):([a-z][\w+.-]*):\/\//u.exec(trimmed)
  if (prefix !== null) {
    return `${protocol}:${transport}://${trimmed.slice(prefix[0].length)}`
  }
  const colon = trimmed.indexOf(":")
  if (colon < 0) return `${protocol}://${trimmed}`
  return `${protocol}://${trimmed.slice(colon + 3)}`
}

/** URI 里显式写的传输段 → `resolvePlcDriver` 的提示（只有 FINS 需要区分 TCP/UDP）。 */
function transportOf(transport: string): 'tcp' | 'udp' | 'serial' | undefined {
  if (transport === 'udp') return 'udp'
  if (transport === 'serial') return 'serial'
  if (transport === 'tcp' || transport === 'cotp') return 'tcp'
  return undefined
}

/**
 * 规范式 URI 的传输藏在**协议名**里（`omron-fins-udp`、`modbus-rtu`、`melsec-mc-ascii-tcp`）。
 *
 * 平台目录里 `fins` 是一条「协议族」驱动，具体走 TCP 还是 UDP 由连接串决定；
 * 只认 scheme 第二段（`fins:udp://`）会让 `fins` + `omron-fins-udp://…` 落到 TCP 分支。
 */
function impliedTransportOf(protocol: string): 'tcp' | 'udp' | 'serial' | undefined {
  if (protocol.endsWith('-udp')) return 'udp'
  // `modbus-rtu-over-tcp` 以 `-tcp` 结尾，但它不是串口；顺序必须「先判 udp/serial/tcp 后缀」。
  if (protocol === 'modbus-rtu' || protocol === 'modbus-ascii') return 'serial'
  if (protocol.endsWith('-tcp') || protocol === 'ge-srtp' || protocol === 'siemens-s7' ||
      protocol === 'siemens-s7-200smart') {
    return 'tcp'
  }
  return undefined
}

/** 协议名 → 驱动声明。查不到说明 `resolvePlcDriver` 与库的驱动表已经漂移。 */
function driverOf(protocol: PlcProtocol) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
  if (driver === undefined) {
    throw new UnsupportedDriverError(
      protocol,
      `plc4x-ts 里没有协议 ${protocol} 的驱动；可用：${BUILTIN_DRIVERS.map((item) => item.protocol).join(' / ')}`,
    )
  }
  return driver
}
