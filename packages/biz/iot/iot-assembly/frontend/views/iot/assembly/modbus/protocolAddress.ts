/**
 * Modbus 站号区间（`unit-id` 的合法上界）来自库：`@zjarlin/plc4x-ts/shared` 的
 * `modbusStationRange()`（协议名 → 帧格式 → 区间）。本文件不再写 0..255 / 1..247。
 */
import { stationRangeFor } from './stationRange.ts'

export const numericTypes = ['BOOL', 'BYTE', 'WORD', 'DWORD', 'LWORD', 'SINT', 'USINT', 'INT', 'UINT', 'DINT', 'UDINT', 'LINT', 'ULINT', 'REAL', 'LREAL']
export const byteOrders = ['BIG_ENDIAN', 'LITTLE_ENDIAN', 'BIG_ENDIAN_BYTE_SWAP', 'LITTLE_ENDIAN_BYTE_SWAP']
export const modbusAreas = [
  { value: 'coil', label: '线圈（01 / 05 / 15）' },
  { value: 'discrete-input', label: '离散输入（02）' },
  { value: 'holding-register', label: '保持寄存器（03 / 06 / 16）' },
  { value: 'input-register', label: '输入寄存器（04）' }
]
export const s7Areas = [{ value: 'DB', label: '数据块 DB' }, { value: 'M', label: '标志区 M' }, { value: 'I', label: '输入区 I' }, { value: 'Q', label: '输出区 Q' }]
export interface ArrayAddress { dataType: string; count: number; array: boolean }
export interface ModbusAddress extends ArrayAddress {
  kind: 'modbus'; area: string; offset: number; stringLength: number; unitId?: number; byteOrder?: string
  /**
   * 寄存器取位（DI 网关常见形态：一个寄存器打包多路数字量）。
   * 置位后渲染为 `<区>:<地址>.<bit>`，由平台侧读整寄存器再按位取。
   * 只对 holding-register / input-register 有意义；线圈与离散输入本身就是位。
   */
  bitPacked?: boolean
  bit?: number
}
export interface S7Address extends ArrayAddress { kind: 's7'; area: string; block: number; offset: number; bit: number }
export type PlcDeviceFamily = 'melsec' | 'omron' | 'ge'
export interface PlcDeviceAddress extends ArrayAddress {
  kind: 'plc-device'; family: PlcDeviceFamily; area: string; offset: number; bit?: number; dataType: string; station?: number
}
export interface OpcuaAddress { kind: 'opcua'; namespace: number; identifierType: string; identifier: string; attribute: string; dataType: string }
export interface MqttAddress { kind: 'mqtt'; topic: string; pointer: string }
export type ProtocolAddress = ModbusAddress | S7Address | PlcDeviceAddress | OpcuaAddress | MqttAddress

/** 三族 plc4x-ts 驱动支持的设备/区；与后端 address-converter 的设备表同源。 */
export const plcDeviceAreas: Record<PlcDeviceFamily, ReadonlyArray<{ value: string; label: string }>> = {
  melsec: [
    { value: 'D', label: 'D 数据寄存器' }, { value: 'SD', label: 'SD 特殊寄存器' },
    { value: 'W', label: 'W 字继电器（十六进制）' }, { value: 'SW', label: 'SW 特殊字（十六进制）' },
    { value: 'R', label: 'R 文件寄存器' }, { value: 'Z', label: 'Z 变址' }, { value: 'ZR', label: 'ZR 文件寄存器' },
    { value: 'TN', label: 'TN 定时器当前值' }, { value: 'SN', label: 'SN 计数器当前值' }, { value: 'CN', label: 'CN 计数器当前值' },
    { value: 'M', label: 'M 辅助继电器' }, { value: 'X', label: 'X 输入继电器（十六进制）' },
    { value: 'Y', label: 'Y 输出继电器（十六进制）' }, { value: 'SM', label: 'SM 特殊继电器' },
    { value: 'S', label: 'S 步进继电器' }, { value: 'L', label: 'L 锁存继电器' }, { value: 'F', label: 'F 编辑器继电器' },
    { value: 'V', label: 'V 梯形图继电器' }, { value: 'B', label: 'B 继电器（十六进制）' },
    { value: 'SB', label: 'SB 特殊继电器（十六进制）' }, { value: 'DX', label: 'DX 继电器（十六进制）' },
    { value: 'DY', label: 'DY 继电器（十六进制）' }, { value: 'TS', label: 'TS 定时器触点' },
    { value: 'TC', label: 'TC 定时器线圈' }, { value: 'SS', label: 'SS 步进触点' }, { value: 'SC', label: 'SC 步进线圈' },
    { value: 'CS', label: 'CS 计数器触点' }, { value: 'CC', label: 'CC 计数器线圈' },
  ],
  omron: [
    { value: 'CIO', label: 'CIO 输入输出继电器' }, { value: 'W', label: 'W 内部继电器' },
    { value: 'H', label: 'H 保持继电器' }, { value: 'A', label: 'A 辅助继电器' },
    { value: 'D', label: 'D 数据存储器' }, { value: 'EM', label: 'EM 扩展数据存储器' },
    { value: 'T', label: 'T 定时器' }, { value: 'CNT', label: 'CNT 计数器' },
    { value: 'DM', label: 'DM（D 的别名）' }, { value: 'C', label: 'C（CIO 的别名）' },
    { value: 'WR', label: 'WR（W 的别名）' }, { value: 'HR', label: 'HR（H 的别名）' },
    { value: 'AR', label: 'AR（A 的别名）' }, { value: 'E', label: 'E（EM 的别名）' },
    { value: 'TIM', label: 'TIM（T 的别名）' },
  ],
  ge: [
    { value: 'R', label: 'R 寄存器' }, { value: 'AI', label: 'AI 模拟输入' }, { value: 'AQ', label: 'AQ 模拟输出' },
    { value: 'I', label: 'I 输入位' }, { value: 'Q', label: 'Q 输出位' }, { value: 'M', label: 'M 内部位' },
    { value: 'T', label: 'T 定时器位' }, { value: 'S', label: 'S 状态位' }, { value: 'G', label: 'G 全局位' },
    { value: 'SA', label: 'SA 特殊位' }, { value: 'SB', label: 'SB 特殊位' }, { value: 'SC', label: 'SC 特殊位' },
  ],
}
export const plcBitAreas: Record<PlcDeviceFamily, readonly string[]> = {
  melsec: ['M', 'X', 'Y', 'SM', 'S', 'L', 'F', 'V', 'B', 'SB', 'DX', 'DY', 'TS', 'TC', 'SS', 'SC', 'CS', 'CC'],
  // 欧姆龙的位号是字地址内的可选访问方式；GE 位区同样可按字节访问，
  // 只有三菱的设备表把位设备与字设备严格分开，所以这里只有 melsec 需要限制 BOOL。
  omron: [],
  ge: [],
}
export const plcWordOnlyAreas: Record<PlcDeviceFamily, readonly string[]> = {
  melsec: ['D', 'SD', 'W', 'SW', 'R', 'Z', 'ZR', 'TN', 'SN', 'CN'],
  omron: [],
  ge: ['R', 'AI', 'AQ'],
}
const plcHexAreas = ['X', 'Y', 'B', 'SB', 'DX', 'DY', 'W', 'SW']
const omronAliases: Record<string, string> = { C: 'CIO', WR: 'W', HR: 'H', AR: 'A', DM: 'D', E: 'EM', TIM: 'T' }

export function defaultAddress(protocol: string, schema?: string): ProtocolAddress | undefined {
  const schemaType = schema?.split(';')[0]
  const dataType = schemaType === 'boolean' ? 'BOOL' : schemaType === 'integer' ? 'DINT' : schemaType === 'number' ? 'REAL' : 'INT'
  if (protocol.startsWith('modbus-')) {
    return { kind: 'modbus', area: 'holding-register', offset: 0, dataType: schemaType === 'string' ? 'STRING' : dataType, stringLength: 20, count: 1, array: false }
  }
  if (protocol === 's7' || protocol.startsWith('siemens-s7')) {
    return { kind: 's7', area: 'DB', block: 1, offset: 0, bit: 0, dataType, count: 1, array: false }
  }
  if (protocol.startsWith('melsec-mc-')) {
    return { kind: 'plc-device', family: 'melsec', area: 'D', offset: 0, dataType: 'INT', count: 1, array: false }
  }
  if (protocol.startsWith('omron-fins-')) {
    return { kind: 'plc-device', family: 'omron', area: 'DM', offset: 0, dataType: 'INT', count: 1, array: false }
  }
  if (protocol === 'ge-srtp') {
    return { kind: 'plc-device', family: 'ge', area: 'R', offset: 1, dataType: 'INT', count: 1, array: false }
  }
  if (protocol === 'opcua') {
    return { kind: 'opcua', namespace: 2, identifierType: 's', identifier: '', attribute: '', dataType: '' }
  }
  if (protocol === 'mqtt') {
    return { kind: 'mqtt', topic: '', pointer: '' }
  }
  return undefined
}

// 这里只逆向映射表单能完整表达的语法；复杂选择、扩展区或未知选项保留原始地址。
export function parseProtocolAddress(protocol: string, driver: string, text: string): ProtocolAddress | undefined {
  if (protocol.startsWith('modbus-')) {
    return parseModbus(text)
  }
  if (protocol === 's7' || protocol.startsWith('siemens-s7')) {
    return parseS7(text)
  }
  if (protocol.startsWith('melsec-mc-')) {
    return parsePlcDevice('melsec', text)
  }
  if (protocol.startsWith('omron-fins-')) {
    return parsePlcDevice('omron', text)
  }
  if (protocol === 'ge-srtp') {
    return parsePlcDevice('ge', text)
  }
  if (protocol === 'opcua') {
    return parseOpcua(text, driver)
  }
  if (protocol === 'mqtt') {
    return parseMqtt(text)
  }
  return undefined
}

function parseModbus(text: string): ModbusAddress | undefined {
  // 取位写法 `<区>:<地址>.<位>`（如 holding-register:101.8）先单独识别：
  // 它没有数据类型与选项，位号 0..15。
  const packed = /^(holding-register|input-register):(\d+)\.(\d+)$/.exec(text.trim())
  if (packed) {
    const register = Number(packed[2])
    const bit = Number(packed[3])
    if (register < 1 || bit < 0 || bit > 15) {
      return undefined
    }
    return { kind: 'modbus', area: packed[1], offset: register - 1, bitPacked: true, bit,
      dataType: 'BOOL', stringLength: 20, count: 1, array: false }
  }
  const address = /^(coil|discrete-input|holding-register|input-register):(\d+)(\[0\.\.(\d+)\])?(?::([A-Z_]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const alias = /^([0134])x?(\d{4,5})(\[0\.\.(\d+)\])?(?::([A-Z_]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const match = address || alias
  if (!match) {
    return undefined
  }
  const areas: Record<string, string> = { '0': 'coil', '1': 'discrete-input', '3': 'input-register', '4': 'holding-register' }
  const area = address ? match[1] : areas[match[1]]
  const bitArea = ['coil', 'discrete-input'].includes(area)
  const dataType = match[5] || (bitArea ? 'BOOL' : 'INT')
  if (![...numericTypes, 'STRING', 'WSTRING'].includes(dataType)) {
    return undefined
  }
  const result: ModbusAddress = {
    kind: 'modbus', area, offset: Number(match[2]) - 1, array: !!match[3], count: match[3] ? Number(match[4]) + 1 : 1,
    dataType, stringLength: Number(match[6] || 20)
  }
  const seen = new Set<string>()
  for (const option of (match[7] || '').split(',').map((value) => value.trim()).filter(Boolean)) {
    const pair = /^(unit-id|byte-order):\s*(\d+|'[A-Z_]+'|"[A-Z_]+")$/.exec(option)
    if (!pair || seen.has(pair[1])) {
      return undefined
    }
    seen.add(pair[1])
    if (pair[1] === 'unit-id') {
      if (!/^\d+$/.test(pair[2])) {
        return undefined
      }
      result.unitId = Number(pair[2])
    } else {
      const order = pair[2].slice(1, -1)
      if (!byteOrders.includes(order)) {
        return undefined
      }
      result.byteOrder = order
    }
  }
  return result
}

function parseS7(text: string): S7Address | undefined {
  const db = /^%DB(\d+)(?:\.DB[XBWD]?|:)(\d+)(?:\.([0-7]))?(\[0\.\.(\d+)\])?:([A-Z]+)$/.exec(text)
  const other = /^%([MIQ])[XBWD]?(\d+)(?:\.([0-7]))?(\[0\.\.(\d+)\])?:([A-Z]+)$/.exec(text)
  const match = db || other
  if (!match || !numericTypes.includes(match[6])) {
    return undefined
  }
  // 非 BOOL 的位偏移不能无损转换成字节地址。
  if (match[6] !== 'BOOL' && match[3] !== undefined) {
    return undefined
  }
  return { kind: 's7', area: db ? 'DB' : match[1], block: db ? Number(match[1]) : 1, offset: Number(match[2]),
    bit: Number(match[3] || 0), array: !!match[4], count: match[4] ? Number(match[5]) + 1 : 1, dataType: match[6] }
}

function parsePlcDevice(family: PlcDeviceFamily, text: string): PlcDeviceAddress | undefined {
  const match = /^([A-Za-z]+)([0-9A-Fa-f]+)(?:\.(\d+))?(?:\[0\.\.(\d+)\])?(?::([A-Z_]+))?(?:\{([^{}]*)\})?$/.exec(text.trim())
  if (!match) return undefined
  const rawArea = (match[1] ?? '').toUpperCase()
  const digits = match[2] ?? ''
  const area = family === 'omron' ? omronAliases[rawArea] ?? rawArea : rawArea
  if (!plcDeviceAreas[family].some((item) => item.value === area)) return undefined
  const hex = family === 'melsec' && plcHexAreas.includes(area)
  if (hex ? !/^[0-9A-Fa-f]+$/.test(digits) : !/^\d+$/.test(digits)) return undefined
  const offset = Number.parseInt(digits, hex ? 16 : 10)
  const min = family === 'ge' ? 1 : 0
  const max = family === 'ge' ? 65536 : family === 'omron' ? 65535 : 0xffffff
  if (!Number.isInteger(offset) || offset < min || offset > max) return undefined
  const bit = match[3] === undefined ? undefined : Number(match[3])
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > 15)) return undefined
  const count = match[4] === undefined ? 1 : Number(match[4]) + 1
  if (!Number.isInteger(count) || count < 1) return undefined
  const dataType = match[5] ?? (family === 'omron' && bit !== undefined ? 'BOOL' : 'INT')
  if (!numericTypes.includes(dataType)) return undefined
  let station: number | undefined
  for (const item of (match[6] ?? '').split(',').map((value) => value.trim()).filter(Boolean)) {
    const pair = /^station:\s*(\d+)$/.exec(item)
    if (!pair) return undefined
    station = Number(pair[1])
  }
  if (station !== undefined && (!Number.isInteger(station) || station < 0 || station > 255)) return undefined
  return {
    kind: 'plc-device', family, area, offset,
    ...(bit === undefined ? {} : { bit }),
    dataType, count, array: match[4] !== undefined,
    ...(station === undefined ? {} : { station }),
  }
}

function parseOpcua(text: string, driver: string): OpcuaAddress | undefined {
  const native = driver === 'opcua'
  const match = (native ? /^ns=(\d+);([isgb])=(.+)$/ : /^ns=(\d+);([isgb])=([^;|]+)(?:;a=([^;]+))?(?:;([A-Z_]+))?$/).exec(text)
  if (!match || (!native && /\[.*\]$/.test(match[3]))) {
    return undefined
  }
  return { kind: 'opcua', namespace: Number(match[1]), identifierType: match[2], identifier: match[3], attribute: match[4] || '', dataType: match[5] || '' }
}

function parseMqtt(text: string): MqttAddress | undefined {
  const separator = text.indexOf('#')
  const topic = separator < 0 ? text : text.slice(0, separator)
  const pointer = separator < 0 ? '' : text.slice(separator + 1)
  try {
    validateMqtt(topic, pointer)
    return { kind: 'mqtt', topic, pointer }
  } catch {
    return undefined
  }
}

function validateMqtt(topic: string, pointer: string) {
  if (!topic || topic.length > 1000 || topic.includes('\u0000') || /[+#]/.test(topic)) {
    throw new Error('MQTT 主题不能为空、不能包含 +、# 或空字符')
  }
  if (pointer && !pointer.startsWith('/')) {
    throw new Error('JSON Pointer 须以 / 开头')
  }
  if (!pointer) {
    return
  }
  for (const part of pointer.slice(1).split('/')) {
    if (/~(?:[^01]|$)/.test(part)) {
      throw new Error('JSON Pointer 的 ~ 只能写作 ~0 或 ~1')
    }
  }
}

function integer(value: number, min: number, max: number, label: string) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label}须为 ${min} 至 ${max} 的整数`)
  }
}
function selection(address: ArrayAddress) {
  integer(address.count, 1, 65535, '元素数量')
  return address.array ? `[0..${address.count - 1}]` : ''
}

export function renderProtocolAddress(address: ProtocolAddress, driver: string, writable = false): string {
  if (address.kind === 'modbus') {
    if (driver === 'modbus-strict') {
      integer(address.offset, 0, 65535, '协议偏移')
      if (!modbusAreas.some((area) => area.value === address.area)) throw new Error('Modbus 存储区不合法')
      if (writable || address.array || address.bitPacked || address.unitId !== undefined || address.byteOrder) {
        throw new Error('严格校验驱动仅支持单点读取，从站地址在连接中配置')
      }
      const bitArea = ['coil', 'discrete-input'].includes(address.area)
      if (!(bitArea ? ['BOOL'] : ['INT', 'UINT']).includes(address.dataType)) {
        throw new Error('严格校验驱动仅支持 BOOL 位或 16 位无符号寄存器')
      }
      return `${address.area}:${address.offset + 1}${bitArea ? '' : `:${address.dataType}`}`
    }
    return renderModbus(address, writable, driver)
  }
  if (address.kind === 's7') {
    integer(address.offset, 0, 2097151, '字节偏移')
    integer(address.block, 1, 64000, '数据块编号')
    integer(address.bit, 0, 7, '位偏移')
    if (!s7Areas.some((area) => area.value === address.area) || !numericTypes.includes(address.dataType)) {
      throw new Error('S7 存储区或数据类型不合法')
    }
    const area = address.area === 'DB' ? `DB${address.block}:` : address.area
    const bit = address.dataType === 'BOOL' ? `.${address.bit}` : ''
    return `%${area}${address.offset}${bit}${selection(address)}:${address.dataType}`
  }
  if (address.kind === 'plc-device') {
    return renderPlcDevice(address)
  }
  if (address.kind === 'mqtt') {
    validateMqtt(address.topic, address.pointer)
    return `${address.topic}${address.pointer ? `#${address.pointer}` : ''}`
  }
  integer(address.namespace, 0, 65535, '命名空间')
  if (!address.identifier || !['s', 'i', 'g', 'b'].includes(address.identifierType)) {
    throw new Error('节点标识不能为空')
  }
  if (address.identifierType === 'i' && (!/^\d+$/.test(address.identifier) || Number(address.identifier) > 4294967295)) {
    throw new Error('数字节点标识须为 0 至 4294967295 的整数')
  }
  if (address.identifierType === 'g' && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(address.identifier)) {
    throw new Error('GUID 节点标识不合法')
  }
  if (address.identifierType === 'b' && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(address.identifier)) {
    throw new Error('二进制节点标识须为 Base64')
  }
  const node = `ns=${address.namespace};${address.identifierType}=${address.identifier}`
  if (driver === 'opcua') {
    if (address.attribute || address.dataType) {
      throw new Error('原生 OPC UA 驱动使用 NodeId，不支持 PLC4X 属性或类型后缀')
    }
    return node
  }
  if (/[;|]/.test(address.identifier) || (address.attribute && !/^[A-Za-z0-9_]+$/.test(address.attribute)) || (address.dataType && !numericTypes.includes(address.dataType))) {
    throw new Error('PLC4X OPC UA 节点属性或数据类型不合法')
  }
  return `${node}${address.attribute ? `;a=${address.attribute}` : ''}${address.dataType ? `;${address.dataType}` : ''}`
}

export type ModbusDialect = 'pdu0' | 'pdu1' | 'modicon'
const referencePrefixes: Record<string, number> = { coil: 0, 'discrete-input': 10000, 'input-register': 30000, 'holding-register': 40000 }
export function displayModbusOffset(offset: number, area: string, dialect: ModbusDialect) {
  if (dialect === 'pdu0') return offset
  if (dialect === 'pdu1') return offset + 1
  if (!(area in referencePrefixes) || offset > 9998) throw new Error('传统引用号仅支持区内偏移 0 至 9998，请切换 PDU 地址口径')
  return referencePrefixes[area] + offset + 1
}
export function parseModbusOffset(value: number, area: string, dialect: ModbusDialect) {
  const offset = dialect === 'pdu0' ? value : dialect === 'pdu1' ? value - 1 : value - referencePrefixes[area] - 1
  integer(offset, 0, dialect === 'modicon' ? 9998 : 65535, '协议偏移')
  return offset
}

function renderPlcDevice(address: PlcDeviceAddress): string {
  const { family, area, dataType } = address
  if (!plcDeviceAreas[family].some((item) => item.value === area) || !numericTypes.includes(dataType)) {
    throw new Error('设备区或数据类型不合法')
  }
  const bitArea = plcBitAreas[family].includes(area)
  const wordOnly = plcWordOnlyAreas[family].includes(area)
  if (bitArea && dataType !== 'BOOL') throw new Error('位设备只能使用 BOOL')
  if (wordOnly && dataType === 'BOOL') throw new Error('字寄存器不能使用 BOOL，请写到位号或改用数值类型')
  if (family === 'ge') {
    integer(address.offset, 1, 65536, 'GE 编号')
  } else if (family === 'omron') {
    integer(address.offset, 0, 65535, '字地址')
    if (dataType === 'BOOL' && address.bit === undefined) throw new Error('BOOL 点位必须填写位号 0 至 15')
  } else {
    integer(address.offset, 0, 0xffffff, '设备号')
  }
  if (address.bit !== undefined) integer(address.bit, 0, 15, '位号')
  if (address.station !== undefined) integer(address.station, 0, 255, '站号')
  const hex = family === 'melsec' && plcHexAreas.includes(area)
  const digits = hex ? address.offset.toString(16).toUpperCase() : String(address.offset)
  const bit = family === 'omron' && address.bit !== undefined ? `.${address.bit}` : ''
  const option = address.station === undefined ? '' : `{station: ${address.station}}`
  return `${area}${digits}${bit}${selection(address)}:${dataType}${option}`
}

function renderModbus(address: ModbusAddress, writable: boolean, driver: string): string {
  integer(address.offset, 0, 65534, '协议偏移')
  if (!modbusAreas.some((area) => area.value === address.area)) {
    throw new Error('Modbus 存储区不合法')
  }
  if (writable && ['discrete-input', 'input-register'].includes(address.area)) {
    throw new Error('离散输入和输入寄存器不支持写入')
  }
  const bitArea = ['coil', 'discrete-input'].includes(address.area)
  if ((bitArea && address.dataType !== 'BOOL') || ![...numericTypes, 'STRING', 'WSTRING'].includes(address.dataType)) {
    throw new Error('线圈和离散输入仅支持 BOOL；寄存器需选择有效数据类型')
  }
  const string = ['STRING', 'WSTRING'].includes(address.dataType)
  if (string) {
    integer(address.stringLength, 1, 250, '字符串长度')
  }
  const width: Record<string, number> = { BOOL: 1, BYTE: 1, SINT: 1, USINT: 1, WORD: 2, INT: 2, UINT: 2, DWORD: 4, DINT: 4, UDINT: 4, REAL: 4, LWORD: 8, LINT: 8, ULINT: 8, LREAL: 8, STRING: address.stringLength, WSTRING: address.stringLength * 2 }
  const array = selection(address)
  const count = address.array ? address.count : 1
  const size = bitArea ? count : Math.ceil(count * width[address.dataType] / 2)
  if (size > (bitArea ? 2000 : 125) || address.offset + size > 65535) {
    throw new Error('点位范围超出驱动的单请求容量或地址空间')
  }
  const context: string[] = []
  if (address.unitId !== undefined) {
    // 区间来自库（`stationRangeFor` → `modbusStationRange`），不在这里第三次抄一遍。
    // 注意 `min` 是 0：MBAP 与串行帧都允许 0（广播 / 网关自身），
    // 早先串口写死 1 会让「广播写」这类现场用法在点位上配不出来。
    const range = stationRangeFor(driver)
    integer(address.unitId, range.min, range.max, '从站地址')
    context.push(`unit-id: ${address.unitId}`)
  }
  if (address.byteOrder) {
    if (!byteOrders.includes(address.byteOrder)) {
      throw new Error('字节序不合法')
    }
    context.push(`byte-order: '${address.byteOrder}'`)
  }
  const type = `${address.dataType}${string ? `(${address.stringLength})` : ''}`
  // 取位写法不带数据类型与选项：位打包点位没有「整寄存器类型」可言。
  if (address.bitPacked) {
    const bit = address.bit ?? 0
    if (!Number.isInteger(bit) || bit < 0 || bit > 15) {
      throw new Error('位号须在 0 至 15 之间')
    }
    return `${address.area}:${address.offset + 1}.${bit}`
  }
  return `${address.area}:${address.offset + 1}${array}:${type}${context.length ? `{${context.join(', ')}}` : ''}`
}
