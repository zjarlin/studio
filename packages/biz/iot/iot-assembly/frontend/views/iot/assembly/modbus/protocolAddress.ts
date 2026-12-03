/**
 * 类型名、字节序、存储区、设备区**全部来自 `@zjarlin/plc4x-ts/shared`**。
 *
 * 这里只做三件业务侧才有的事：
 * 1. 把表单结构（`ProtocolAddress`）与协议地址串互转；
 * 2. 补「这个驱动支持哪些写法」的平台口径（`modbus-strict` 这类平台专属驱动）；
 * 3. 用中文错误文案告诉现场「哪一格填错了」。
 *
 * **不要**在这里再抄类型名数组或区表：早先就是四份副本（库、本文件、两个 `.vue`），
 * 漏改的症状全是静默的 —— 下拉里选得到但转换不了、字设备被配成 BOOL 读回一段
 * 错位数据、十六进制设备按十进制解析。判据：本文件不该出现 `'INT'` / `'coil'`
 * 这类协议词汇的**清单**（单个字面量做分支判断可以）。
 */
import {
  MODBUS_ADDRESS_LIMITS,
  MODBUS_AREA_SPECS,
  PLC_AREA_LIMITS,
  PLC_DEVICE_AREAS,
  MODBUS_REFERENCE_MAX_OFFSET,
  PLC_DATA_FORMAT_NAMES,
  PLC_NUMERIC_TYPE_NAMES,
  dataFormatLabelOf,
  parsePlcDataFormat,
  PLC_TEXT_TYPE_NAMES,
  PLC_WORD_MAX_BIT,
  S7_ADDRESS_LIMITS,
  S7_AREA_SPECS,
  bitOnlyAreasOf,
  isModbusBitArea,
  isModbusWritableArea,
  modbusOffsetOf,
  modbusReferenceOf,
  type ModbusDialect as LibraryModbusDialect,
  plcAreaOf,
  plcDataTypeSpec,
  plcTypeBytes,
  isPlcNumericTypeName,
  modbusAreaNameOf,
  modbusAreaSpecOf,
  s7AreaSpecOf,
  type PlcDeviceFamily as LibraryPlcDeviceFamily,
  wordOnlyAreasOf,
} from '@zjarlin/plc4x-ts/shared'
import { stationRangeFor } from './stationRange.ts'

/** 数值类型下拉的选项（顺序来自库）。 */
export const numericTypes: readonly string[] = PLC_NUMERIC_TYPE_NAMES

/** 可写进地址的字符串类型（`WSTRING` 没有实现，不在其中）。 */
export const stringTypes: readonly string[] = PLC_TEXT_TYPE_NAMES

/**
 * 字节序下拉的取值域。
 *
 * 直接取库的 `PLC_DATA_FORMAT_NAMES`：地址里存的是 Kotlin/平台记法（`BIG_ENDIAN`…），
 * 驱动认的是四字母（`ABCD`…），两者由 `parsePlcDataFormat()` 互相认；界面只需把
 * 「那一列的名字」列出来，不维护第二份枚举 —— 早先这里手抄一遍，库新增写法时下拉里
 * 没有，控件显示成空，用户随手选一个就把字节序静默改掉。
 */
export const byteOrders: readonly string[] = PLC_DATA_FORMAT_NAMES.map((item) => item.name)

/**
 * 字节序的人话标题：直接委托库的 `dataFormatLabelOf()`（`BIG_ENDIAN` / `ABCD` 都认）。
 *
 * 这里只负责「认不出时原样回显」这一条界面策略：存量里的非标写法也要能看见，
 * 变成空串会让用户以为没配、随手选一个就把字节序静默改掉。
 */
export function byteOrderLabel(order: string): string {
  const text = order.trim()
  return dataFormatLabelOf(text) ?? text
}

/**
 * 字节序 → 平台记法（`BIG_ENDIAN` / `LITTLE_ENDIAN_BYTE_SWAP`…）的**归一**。
 *
 * 地址串里两种写法都合法：存量点表与连接写的是平台枚举名，而驱动层（以及
 * `plc4x-ts` 的地址换算产物）给的是四字母 `ABCD` / `CDAB`。早先这里只认平台名，
 * 于是带 `byte-order: 'ABCD'` 的存量点位**整条解析失败** —— 接入页回显原始串、
 * 地址/类型/读写全空，保存还被判成「地址为空」。两种写法都收，统一成下拉的取值。
 *
 * 认不出来返回 `undefined`，由调用方决定是当成「没配」还是报错；本函数不做策略。
 */
export function byteOrderOf(value: string): string | undefined {
  const text = value.trim()
  if (text === '') return undefined
  const byName = PLC_DATA_FORMAT_NAMES.find((item) => item.name === text.toUpperCase())
  if (byName !== undefined) return byName.name
  const format = parsePlcDataFormat(text)
  return format === undefined
    ? undefined
    : PLC_DATA_FORMAT_NAMES.find((item) => item.format === format)?.name
}

/** 存储区下拉（标签与顺序来自库）。 */
export const modbusAreas = MODBUS_AREA_SPECS

/** S7 区下拉（标签与顺序来自库）。 */
export const s7Areas = S7_AREA_SPECS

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
export type PlcDeviceFamily = LibraryPlcDeviceFamily
export interface PlcDeviceAddress extends ArrayAddress {
  kind: 'plc-device'; family: PlcDeviceFamily; area: string; offset: number; bit?: number; dataType: string; station?: number
}
export interface OpcuaAddress { kind: 'opcua'; namespace: number; identifierType: string; identifier: string; attribute: string; dataType: string }
export interface MqttAddress { kind: 'mqtt'; topic: string; pointer: string }
export type ProtocolAddress = ModbusAddress | S7Address | PlcDeviceAddress | OpcuaAddress | MqttAddress

/**
 * 三族的设备/区（下拉用）、位设备、字设备。
 *
 * 三张派生表都从库的 `PLC_DEVICE_AREAS` 过滤出来，**没有第二份区名清单**：
 * 早先这些数组在这里手抄一遍，与后端的地址换算各改各的，症状是「下拉里有的区
 * 保存后转换失败」或者「驱动支持但编辑器不给选」——两种都不报错。
 */
export const plcDeviceAreas: Record<PlcDeviceFamily, ReadonlyArray<{ value: string; label: string }>> = {
  melsec: PLC_DEVICE_AREAS_OF('melsec'),
  omron: PLC_DEVICE_AREAS_OF('omron'),
  ge: PLC_DEVICE_AREAS_OF('ge'),
}

/** 位设备（只能 BOOL）。 */
export const plcBitAreas: Record<PlcDeviceFamily, readonly string[]> = {
  melsec: bitOnlyAreasOf('melsec'),
  omron: bitOnlyAreasOf('omron'),
  ge: bitOnlyAreasOf('ge'),
}

/** 字设备（BOOL 必须写位号 / 不允许位读）。 */
export const plcWordOnlyAreas: Record<PlcDeviceFamily, readonly string[]> = {
  melsec: wordOnlyAreasOf('melsec'),
  omron: wordOnlyAreasOf('omron'),
  ge: wordOnlyAreasOf('ge'),
}

/**
 * 区表 → 下拉形状。
 *
 * 别名区（欧姆龙的 `DM` / `C` / `WR`…）**留在下拉里**：现场口头就这么叫。
 * 分类（位/字/十六进制）由库的 `bitOnlyAreasOf` 等函数过滤，别名不会被当成
 * 位设备或字设备 —— 分类与别名归一都只有库那一份判据。
 */
function PLC_DEVICE_AREAS_OF(family: PlcDeviceFamily): ReadonlyArray<{ value: string; label: string }> {
  return PLC_DEVICE_AREAS[family].map((spec) => ({ value: spec.value, label: spec.label }))
}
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
  // 它没有数据类型与选项，位号上界由库的 `PLC_WORD_MAX_BIT` 给（字是 16 位）。
  const packed = /^(holding-register|input-register):(\d+)\.(\d+)$/.exec(text.trim())
  if (packed) {
    const register = Number(packed[2])
    const bit = Number(packed[3])
    if (register < 1 || bit < 0 || bit > PLC_WORD_MAX_BIT) {
      return undefined
    }
    return { kind: 'modbus', area: packed[1], offset: register - 1, bitPacked: true, bit,
      dataType: 'BOOL', stringLength: 20, count: 1, array: false }
  }
  // 类型名可能带数字（`FLOAT32` / `INT16`），早先 `[A-Z_]+` 把它们整条判成
  // 「无法识别」，于是下拉里能选、填进去却解析不出结构化字段。
  const address = /^(coil|discrete-input|holding-register|input-register):(\d+)(\[0\.\.(\d+)\])?(?::([A-Za-z_0-9]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const alias = /^([0134])x?(\d{4,5})(\[0\.\.(\d+)\])?(?::([A-Za-z_0-9]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const match = address || alias
  if (!match) {
    return undefined
  }
  // 区名归一（含手册数字段与驱动短名）只有库那一份。
  const area = modbusAreaNameOf(String(match[1] ?? ''))
  if (area === undefined) {
    return undefined
  }
  const bitArea = isModbusBitArea(area)
  const dataType = (match[5] || (bitArea ? 'BOOL' : 'INT')).toUpperCase()
  if (plcDataTypeSpec(dataType) === undefined) {
    return undefined
  }
  const result: ModbusAddress = {
    kind: 'modbus', area, offset: Number(match[2]) - 1, array: !!match[3], count: match[3] ? Number(match[4]) + 1 : 1,
    dataType, stringLength: Number(match[6] || 20)
  }
  const seen = new Set<string>()
  for (const option of (match[7] || '').split(',').map((value) => value.trim()).filter(Boolean)) {
    const pair = /^(unit-id|byte-order):\s*(\d+|'[^']*'|"[^"]*")$/.exec(option)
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
      // 两种写法都收：平台枚举名（存量点表）与四字母（驱动/换算产物）。
      const order = byteOrderOf(pair[2].slice(1, -1))
      if (order === undefined) {
        return undefined
      }
      result.byteOrder = order
    }
  }
  return result
}

function parseS7(text: string): S7Address | undefined {
  const db = /^%DB(\d+)(?:\.DB[XBWD]?|:)(\d+)(?:\.([0-7]))?(\[0\.\.(\d+)\])?:([A-Z0-9_]+)$/.exec(text)
  const other = /^%([MIQ])[XBWD]?(\d+)(?:\.([0-7]))?(\[0\.\.(\d+)\])?:([A-Z0-9_]+)$/.exec(text)
  const match = db || other
  if (!match || s7AreaSpecOf(db ? 'DB' : match[1]) === undefined) {
    return undefined
  }
  // 类型名认全部已知写法（`FLOAT32` / `INT16`…），不只是下拉里那批。
  const typeName = (match[6] ?? '').toUpperCase()
  if (!isPlcNumericTypeName(typeName)) {
    return undefined
  }
  // 非 BOOL 的位偏移不能无损转换成字节地址。
  if (typeName !== 'BOOL' && match[3] !== undefined) {
    return undefined
  }
  if (Number(match[2]) > S7_ADDRESS_LIMITS.maxOffset) return undefined
  if (db && Number(match[1]) > S7_ADDRESS_LIMITS.maxBlock) return undefined
  return { kind: 's7', area: db ? 'DB' : match[1]!, block: db ? Number(match[1]) : 1, offset: Number(match[2]),
    bit: Number(match[3] || 0), array: !!match[4], count: match[4] ? Number(match[5]) + 1 : 1, dataType: typeName }
}

function parsePlcDevice(family: PlcDeviceFamily, text: string): PlcDeviceAddress | undefined {
  // 类型名可能带数字（`FLOAT32` / `INT16`）：早先 `[A-Z_]+` 让「别名区 + 现代类型名」
  // 的组合整条解析不出来，键盘上明明是对的地址却退化成「原始地址」模式。
  const match = /^([A-Za-z]+)([0-9A-Fa-f]+)(?:\.(\d+))?(?:\[0\.\.(\d+)\])?(?::([A-Za-z_0-9]+))?(?:\{([^{}]*)\})?$/.exec(text.trim())
  if (!match) return undefined
  const rawArea = (match[1] ?? '').toUpperCase()
  const digits = match[2] ?? ''
  // 别名归一与区表查询都在库里（`plcAreaOf` 会把 DM/HR/TIM… 归一到规范区）。
  const spec = plcAreaOf(family, rawArea)
  if (spec === undefined) return undefined
  const area = spec.value
  const hex = spec.hex === true
  if (hex ? !/^[0-9A-Fa-f]+$/.test(digits) : !/^\d+$/.test(digits)) return undefined
  const offset = Number.parseInt(digits, hex ? 16 : 10)
  const limits = PLC_AREA_LIMITS[family]
  if (!Number.isInteger(offset) || offset < limits.min || offset > limits.max) return undefined
  const bit = match[3] === undefined ? undefined : Number(match[3])
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > PLC_WORD_MAX_BIT)) return undefined
  const count = match[4] === undefined ? 1 : Number(match[4]) + 1
  if (!Number.isInteger(count) || count < 1) return undefined
  const dataType = (match[5] ?? (family === 'omron' && bit !== undefined ? 'BOOL' : 'INT')).toUpperCase()
  if (!isPlcNumericTypeName(dataType)) return undefined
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
      integer(address.offset, 0, MODBUS_ADDRESS_LIMITS.maxOffset, '协议偏移')
      if (modbusAreaSpecOf(address.area) === undefined) throw new Error('Modbus 存储区不合法')
      if (writable || address.array || address.bitPacked || address.unitId !== undefined || address.byteOrder) {
        throw new Error('严格校验驱动仅支持单点读取，从站地址在连接中配置')
      }
      const bitArea = isModbusBitArea(address.area)
      if (!(bitArea ? ['BOOL'] : ['INT', 'UINT']).includes(address.dataType)) {
        throw new Error('严格校验驱动仅支持 BOOL 位或 16 位无符号寄存器')
      }
      return `${address.area}:${address.offset + 1}${bitArea ? '' : `:${address.dataType}`}`
    }
    return renderModbus(address, writable, driver)
  }
  if (address.kind === 's7') {
    integer(address.offset, 0, S7_ADDRESS_LIMITS.maxOffset, '字节偏移')
    const s7Spec = s7AreaSpecOf(address.area)
    if (s7Spec === undefined || !isPlcNumericTypeName(address.dataType)) {
      throw new Error('S7 存储区或数据类型不合法')
    }
    if (s7Spec.block === true) {
      integer(address.block, S7_ADDRESS_LIMITS.minBlock, S7_ADDRESS_LIMITS.maxBlock, '数据块编号')
    }
    integer(address.bit, 0, S7_ADDRESS_LIMITS.maxBit, '位偏移')
    const area = s7Spec.block === true ? `DB${address.block}:` : address.area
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
  if (/[;|]/.test(address.identifier) || (address.attribute && !/^[A-Za-z0-9_]+$/.test(address.attribute)) || (address.dataType && !isPlcNumericTypeName(address.dataType))) {
    throw new Error('PLC4X OPC UA 节点属性或数据类型不合法')
  }
  return `${node}${address.attribute ? `;a=${address.attribute}` : ''}${address.dataType ? `;${address.dataType}` : ''}`
}

/** 这个类型名是不是字符串（`STRING`）；下拉与「字符串长度」输入框共用。 */
export function isTextType(dataType: string): boolean {
  return plcDataTypeSpec(dataType)?.text === true
}

/**
 * Modbus 地址显示口径。三个名字与三本手册一一对应（`pdu0` 零基 / `pdu1` 一基 /
 * `modicon` 传统引用号），换算实现只有库那一份。
 */
export type ModbusDialect = LibraryModbusDialect

/** PDU 偏移 → 当前显示口径的编号。越界由库报错（不在这里截断）。 */
export function displayModbusOffset(offset: number, area: string, dialect: ModbusDialect): number {
  return modbusReferenceOf(offset, area, dialect)
}

/** 当前显示口径的编号 → PDU 偏移（范围由库与调用方共同校验）。 */
export function parseModbusOffset(value: number, area: string, dialect: ModbusDialect): number {
  const offset = modbusOffsetOf(value, area, dialect)
  integer(
    offset,
    0,
    dialect === 'modicon' ? MODBUS_REFERENCE_MAX_OFFSET : MODBUS_ADDRESS_LIMITS.maxOffset,
    '协议偏移'
  )
  return offset
}

function renderPlcDevice(address: PlcDeviceAddress): string {
  const { family, dataType } = address
  // 别名的“是不是一个合法区”由库回答；渲染出去用规范区名（现场可读）。
  const spec = plcAreaOf(family, address.area)
  if (spec === undefined || !isPlcNumericTypeName(dataType)) {
    throw new Error('设备区或数据类型不合法')
  }
  const area = spec.value
  if (spec.boolOnly === true && dataType !== 'BOOL') throw new Error('位设备只能使用 BOOL')
  if (spec.wordOnly === true && dataType === 'BOOL') {
    throw new Error('字寄存器不能使用 BOOL，请写到位号或改用数值类型')
  }
  const limits = PLC_AREA_LIMITS[family]
  integer(address.offset, limits.min, limits.max, limits.label)
  if (family === 'omron' && dataType === 'BOOL' && address.bit === undefined) {
    throw new Error(`BOOL 点位必须填写位号 0 至 ${PLC_WORD_MAX_BIT}`)
  }
  if (address.bit !== undefined) integer(address.bit, 0, PLC_WORD_MAX_BIT, '位号')
  if (address.station !== undefined) integer(address.station, 0, 255, '站号')
  const hex = spec.hex === true
  const digits = hex ? address.offset.toString(16).toUpperCase() : String(address.offset)
  const bit = family === 'omron' && address.bit !== undefined ? `.${address.bit}` : ''
  const option = address.station === undefined ? '' : `{station: ${address.station}}`
  return `${area}${digits}${bit}${selection(address)}:${dataType}${option}`
}

function renderModbus(address: ModbusAddress, writable: boolean, driver: string): string {
  integer(address.offset, 0, MODBUS_ADDRESS_LIMITS.maxOffset - 1, '协议偏移')
  if (modbusAreaSpecOf(address.area) === undefined) {
    throw new Error('Modbus 存储区不合法')
  }
  // 「只读区」来自库的 `writable`，不是这里另写一份区名列表：
  // 早先两份（本文件与 `useModbusMapping`）各自判断，一处漏改就会让写入打到输入区。
  if (writable && !isModbusWritableArea(address.area)) {
    throw new Error('离散输入和输入寄存器不支持写入')
  }
  const bitArea = isModbusBitArea(address.area)
  const spec = plcDataTypeSpec(address.dataType)
  if (spec === undefined || spec.unsupported === true) {
    throw new Error('线圈和离散输入仅支持 BOOL；寄存器需选择有效数据类型')
  }
  if (bitArea && spec.type !== 'bool') {
    throw new Error('线圈和离散输入仅支持 BOOL；寄存器需选择有效数据类型')
  }
  if (spec.text === true) {
    integer(address.stringLength, 1, 250, '字符串长度')
  }
  // 元素宽度来自库的类型表（`plcTypeBytes`），不在这里再写一张：两张宽度表漂移
  // 会让「单请求容量」判断算错，边界上的数组点位明明超长却放行。
  const width = spec.text === true ? address.stringLength * spec.bytesWidth : (plcTypeBytes(address.dataType) ?? 1)
  const array = selection(address)
  const count = address.array ? address.count : 1
  // 单请求容量与地址空间上界来自库（`MODBUS_ADDRESS_LIMITS`）：编辑器提前拦住
  // 「配了就一定失败」的点位，驱动按同一组数字切段 —— 两份各写一个数字的话，
  // 边界上的数组点位会「保存成功、采集一直 bad」。
  const size = bitArea ? count : Math.ceil(count * width / 2)
  const capacity = bitArea
    ? MODBUS_ADDRESS_LIMITS.maxBitsPerRequest
    : MODBUS_ADDRESS_LIMITS.maxRegistersPerRequest
  if (size > capacity || address.offset + size > MODBUS_ADDRESS_LIMITS.maxOffset + 1) {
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
    const order = byteOrderOf(address.byteOrder)
    if (order === undefined) {
      throw new Error('字节序不合法')
    }
    context.push(`byte-order: '${order}'`)
  }
  const type = `${address.dataType.toUpperCase()}${spec.text === true ? `(${address.stringLength})` : ''}`
  // 取位写法不带数据类型与选项：位打包点位没有「整寄存器类型」可言。
  if (address.bitPacked) {
    const bit = address.bit ?? 0
    if (!Number.isInteger(bit) || bit < 0 || bit > PLC_WORD_MAX_BIT) {
      throw new Error(`位号须在 0 至 ${PLC_WORD_MAX_BIT} 之间`)
    }
    return `${address.area}:${address.offset + 1}.${bit}`
  }
  return `${address.area}:${address.offset + 1}${array}:${type}${context.length ? `{${context.join(', ')}}` : ''}`
}
