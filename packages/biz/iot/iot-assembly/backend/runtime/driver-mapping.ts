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
 * IP、端口、从站号、串口参数都只在这里解析，不另开字段。
 */
import type { PlcConnectOptionsInput } from '@zjarlin/plc4x-ts/shared'
import type { ConnectionConfiguration } from '../../shared/index.ts'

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

const DEFAULT_PORTS: Readonly<Record<string, number>> = {
  'modbus-tcp': 502,
  'modbus-udp': 502,
  'modbus-rtu-over-tcp': 502,
  'modbus-ascii-over-tcp': 502,
  'siemens-s7': 102,
  'siemens-s7-200smart': 102,
  'melsec-mc-tcp': 6000,
  'melsec-mc-udp': 6000,
  'melsec-mc-ascii-tcp': 6000,
  'melsec-mc-ascii-udp': 6000,
  'omron-fins-tcp': 9600,
  'omron-fins-udp': 9600,
  'ge-srtp': 18245,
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

interface ConnectionUrl {
  readonly scheme: string
  readonly host: string
  readonly port?: number
  readonly serialPath?: string
  readonly options: URLSearchParams
}

/** 剥掉 `s7:` / `modbus-tcp:` 这类业务前缀，再交给 URL 解析。 */
function parseConnectionUrl(value: string): ConnectionUrl {
  const trimmed = value.trim()
  const match = /^[A-Za-z][\w.-]*:(?:[a-z][\w+.-]*:\/\/.*)$/iu.exec(trimmed)
  const urlText = match === null ? trimmed : trimmed.slice(trimmed.indexOf(':') + 1)
  let url: URL
  try {
    url = new URL(urlText)
  } catch {
    throw new Error(`现场连接串不是合法的 PLC4X URL：${value}`)
  }
  const scheme = url.protocol.replace(/:$/, '').toLowerCase()
  const host = url.hostname.replace(/^\[/, '').replace(/\]$/, '')
  return {
    scheme,
    host,
    ...(url.port === '' ? {} : { port: Number(url.port) }),
    ...(scheme === 'serial' ? { serialPath: decodeURIComponent(url.pathname) } : {}),
    options: url.searchParams,
  }
}

function numberOption(options: URLSearchParams, names: readonly string[]): number | undefined {
  for (const name of names) {
    const raw = options.get(name)
    if (raw === null || raw.trim() === '') continue
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) throw new Error(`连接参数 ${name} 必须是数字：${raw}`)
    return parsed
  }
  return undefined
}

/** Kotlin / 前端的字节序名 → plc4x-ts 的 `ABCD/BADC/CDAB/DCBA` 记法。 */
export function byteOrderToFormat(value: string | null | undefined): 'ABCD' | 'BADC' | 'CDAB' | 'DCBA' | undefined {
  if (value === null || value === undefined || value.trim() === '') return undefined
  const key = value.trim().toUpperCase().replace(/[-_\s]/g, '')
  const table: Record<string, 'ABCD' | 'BADC' | 'CDAB' | 'DCBA'> = {
    BIGENDIAN: 'ABCD',
    BADC: 'BADC',
    BIGENDIANBYTESWAP: 'BADC',
    LITTLEENDIAN: 'DCBA',
    CDAB: 'CDAB',
    LITTLEENDIANBYTESWAP: 'CDAB',
  }
  const format = table[key]
  if (format === undefined) throw new Error(`未知的字节序：${value}`)
  return format
}

/** `ConnectionConfiguration` → plc4x-ts 连接参数（不含点表，点表按设备装配动态生成）。 */
export function connectionOptionsOf(connection: ConnectionConfiguration): PlcConnectOptionsInput {
  const url = parseConnectionUrl(connection.connectionString)
  const resolved = resolvePlcDriver(connection.driverId, connection.protocolCode,
    url.scheme === 'serial' ? 'serial' : url.scheme === 'udp' ? 'udp' : 'tcp')
  const defaultPort = DEFAULT_PORTS[resolved.protocol]
  const port = url.port ?? defaultPort
  const serial = resolved.protocol.includes('rtu') || resolved.protocol.includes('ascii')
  const needsSerial = serial && !resolved.protocol.includes('-over-tcp')
  const timeout = numberOption(url.options, ['request-timeout-ms', 'timeout-ms', 'timeout'])
  const connectTimeout = numberOption(url.options, ['cotp.connect-timeout-ms', 'connect-timeout-ms'])
  const baudRate = numberOption(url.options, ['serial.baud-rate', 'baud-rate'])
  const dataBits = numberOption(url.options, ['serial.data-bits', 'data-bits'])
  const stopBits = numberOption(url.options, ['serial.stop-bits', 'stop-bits'])
  const station = numberOption(url.options, ['default-unit-identifier', 'unit-id', 'unitid', 'station'])
  if (station !== undefined && (!Number.isInteger(station) || station < 0 || station > 255)) {
    throw new Error(`从站地址必须在 0 至 255：${station}`)
  }
  const parity = url.options.get('serial.parity') ?? url.options.get('parity')
  if (parity !== null && !['none', 'even', 'odd'].includes(parity.toLowerCase())) {
    throw new Error(`串口校验位必须是 none / even / odd：${parity}`)
  }
  const format = byteOrderToFormat(url.options.get('byte-order') ?? url.options.get('format'))

  if (needsSerial && url.serialPath === undefined) {
    throw new Error(`协议 ${resolved.protocol} 需要串口连接串，例如 serial:///dev/ttyUSB0`)
  }
  if (!needsSerial && url.host === '') {
    throw new Error(`协议 ${resolved.protocol} 缺少目标主机：${connection.connectionString}`)
  }
  if (!needsSerial && port === undefined) {
    throw new Error(`协议 ${resolved.protocol} 缺少端口：${connection.connectionString}`)
  }

  return {
    name: connection.id ?? connection.name,
    driver: resolved.protocol,
    zeroBased: true,
    ...(needsSerial ? { serialPath: url.serialPath! } : { host: url.host, port: port! }),
    ...(station === undefined ? {} : { station }),
    ...(format === undefined ? {} : { dataFormat: format }),
    ...(timeout !== undefined && timeout > 0
      ? { timeoutMs: Math.round(timeout) }
      : connection.timeoutMillis > 0 ? { timeoutMs: Math.round(connection.timeoutMillis) } : {}),
    ...(connectTimeout !== undefined && connectTimeout > 0
      ? { connectTimeoutMs: Math.round(connectTimeout) } : {}),
    ...(baudRate === undefined ? {} : { baudRate: Math.round(baudRate) }),
    ...(dataBits === undefined ? {} : { dataBits: dataBits as 5 | 6 | 7 | 8 }),
    ...(stopBits === undefined ? {} : { stopBits: stopBits === 2 ? 2 : 1 }),
    ...(parity === null ? {} : { parity: parity.toLowerCase() as 'none' | 'even' | 'odd' }),
  }
}
