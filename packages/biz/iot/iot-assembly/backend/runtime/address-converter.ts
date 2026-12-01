/**
 * 平台点位地址 → plc4x-ts 地址 + 点表条目。
 *
 * 平台存的是 Apache PLC4X 语法（前端 `protocolAddress.ts` 的渲染结果），
 * plc4x-ts 用的是零基的 `holding:0` / `DB1.DBW0`，两者**不能原样互传**：
 * - Modbus：`holding-register:419:REAL{unit-id: 7, byte-order: 'LITTLE_ENDIAN'}`
 *   → `s=7;format=DCBA;holding:418`，数据类型从地址后缀取；
 * - S7：`%DB1.DBW0:INT` → `DB1.0`，位宽由点表的 `dataType` 决定；
 * - 位打包：`holding-register:101.8` → `holding:100.8`，plc4x-ts 原生支持寄存器内取位。
 *
 * 只处理 plc4x-ts 真正实现的 Modbus / S7。OPC UA、MQTT、IEC 60870 的地址保留在
 * 库里，但 worker 不会把它们误投给别的驱动。
 */
import type { PlcDataFormat, PlcDataType, PlcTag } from '@zjarlin/plc4x-ts/shared'
import type { PropertyConfiguration } from '../../shared/index.ts'
import { byteOrderToFormat, PLC4X_PROTOCOLS, type PlcProtocol } from '@zjarlin/iot-driver-ui/backend/mapping'

export type AddressDirection = 'read' | 'write'

export class AddressConversionError extends Error {
  readonly code = 'INVALID_ADDRESS'

  constructor(message: string) {
    super(message)
    this.name = 'AddressConversionError'
  }
}

export interface ConvertedPoint {
  /** plc4x-ts 驱动认识的地址串。 */
  readonly address: string
  readonly dataType: PlcDataType
  /** 元素个数；数组点位是 `[0..n]` 里的 n+1。 */
  readonly length: number
  readonly dataFormat?: PlcDataFormat
}

const NUMERIC_TYPES = [
  'BOOL', 'BOOLEAN', 'BYTE', 'WORD', 'DWORD', 'LWORD', 'SINT', 'USINT', 'INT', 'UINT',
  'INT16', 'UINT16', 'INT32', 'UINT32', 'INT64', 'UINT64',
  'DINT', 'UDINT', 'LINT', 'ULINT', 'REAL', 'FLOAT', 'FLOAT32', 'LREAL', 'FLOAT64', 'DOUBLE',
] as const

const TYPE_MAP: Readonly<Record<string, PlcDataType>> = {
  BOOL: 'bool',
  BOOLEAN: 'bool',
  BYTE: 'byte',
  USINT: 'byte',
  SINT: 'byte',
  WORD: 'uint16',
  INT: 'int16',
  INT16: 'int16',
  UINT: 'uint16',
  UINT16: 'uint16',
  DWORD: 'uint32',
  DINT: 'int32',
  INT32: 'int32',
  UDINT: 'uint32',
  UINT32: 'uint32',
  LWORD: 'uint64',
  LINT: 'int64',
  INT64: 'int64',
  ULINT: 'uint64',
  UINT64: 'uint64',
  REAL: 'float',
  FLOAT: 'float',
  FLOAT32: 'float',
  LREAL: 'double',
  FLOAT64: 'double',
  DOUBLE: 'double',
  STRING: 'string',
}

/** 与 plc4x-ts 的设备/区表保持一致；漏一个会静默读错区，多一个也不会被驱动拒绝。 */
const MELSEC_BIT_AREAS = new Set(['M', 'X', 'Y', 'SM', 'S', 'L', 'F', 'V', 'B', 'SB', 'DX', 'DY', 'TS', 'TC', 'SS', 'SC', 'CS', 'CC'])
const MELSEC_WORD_AREAS = new Set(['D', 'SD', 'W', 'SW', 'R', 'Z', 'ZR', 'TN', 'SN', 'CN'])
const MELSEC_HEX_AREAS = new Set(['X', 'Y', 'B', 'SB', 'DX', 'DY', 'W', 'SW'])
const OMRON_AREAS = new Set(['CIO', 'W', 'H', 'A', 'D', 'EM', 'T', 'CNT'])
const OMRON_ALIASES: Readonly<Record<string, string>> = {
  C: 'CIO', WR: 'W', HR: 'H', AR: 'A', DM: 'D', E: 'EM', TIM: 'T',
}
const GE_WORD_AREAS = new Set(['R', 'AI', 'AQ'])
const GE_BIT_AREAS = new Set(['I', 'Q', 'M', 'T', 'S', 'G', 'SA', 'SB', 'SC'])

/** 读取平台地址 `{}` 选项里的整数，如 `{station: 2}`。 */
function addressOption(options: string | undefined, name: string): number | undefined {
  for (const item of (options ?? '').split(',').map((value) => value.trim()).filter(Boolean)) {
    const pair = /^([a-z][\w-]*):\s*(\d+)$/i.exec(item)
    if (pair?.[1]?.toLowerCase() === name) return Number(pair[2])
  }
  return undefined
}

const MODBUS_AREA: Readonly<Record<string, string>> = {
  coil: 'coil',
  'discrete-input': 'discrete',
  'input-register': 'input',
  holding: 'holding',
  'holding-register': 'holding',
  '0': 'coil',
  '1': 'discrete',
  '3': 'input',
  '4': 'holding',
}

function plcDataType(name: string, address: string): PlcDataType {
  const type = TYPE_MAP[name.toUpperCase()]
  if (type === undefined) {
    throw new AddressConversionError(`地址 ${address} 的数据类型 ${name} 没有 plc4x-ts 对应实现`)
  }
  return type
}

function prefixes(station: number | undefined, format: PlcDataFormat | undefined): string {
  let out = ''
  if (station !== undefined) out += `s=${station};`
  if (format !== undefined) out += `format=${format};`
  return out
}

/** Modbus：平台一基区内偏移 → plc4x-ts 零基偏移。 */
function convertModbus(text: string, direction: AddressDirection, protocol: PlcProtocol): ConvertedPoint {
  const packed = /^(holding-register|input-register):(\d+)\.(\d+)$/.exec(text)
  if (packed !== null) {
    const offset = Number(packed[2]) - 1
    const bit = Number(packed[3])
    if (offset < 0 || bit < 0 || bit > 15) {
      throw new AddressConversionError(`Modbus 取位地址不合法：${text}`)
    }
    if (direction === 'write' && packed[1] === 'input-register') {
      throw new AddressConversionError(`输入寄存器不支持写入：${text}`)
    }
    return {
      address: `${MODBUS_AREA[String(packed[1] ?? '')]}:${offset}.${bit}`,
      dataType: 'bool',
      length: 1,
    }
  }

  const named = /^(coil|discrete-input|holding-register|input-register):(\d+)(?:\[0\.\.(\d+)\])?(?::([A-Za-z_]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const alias = /^([0134])x?(\d{4,5})(?:\[0\.\.(\d+)\])?(?::([A-Za-z_]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/.exec(text)
  const match = named ?? alias
  if (match === null) {
    throw new AddressConversionError(`无法识别的 Modbus 地址：${text}（示例：holding-register:1:INT / coil:1:BOOL）`)
  }
  const areaKey = String((named === null ? match[1] : named[1]) ?? '')
  const area = MODBUS_AREA[areaKey]
  const offset = Number(match[2]) - 1
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  const typeName = match[4] ?? (area === 'coil' || area === 'discrete' ? 'BOOL' : 'INT')
  const bitArea = area === 'coil' || area === 'discrete'
  if (offset < 0 || !Number.isInteger(count) || count < 1) {
    throw new AddressConversionError(`Modbus 偏移或数组长度不合法：${text}`)
  }
  if (direction === 'write' && (area === 'input' || area === 'discrete')) {
    throw new AddressConversionError(`离散输入 / 输入寄存器不支持写入：${text}`)
  }
  if (bitArea && typeName.toUpperCase() !== 'BOOL') {
    throw new AddressConversionError(`线圈 / 离散输入只支持 BOOL：${text}`)
  }
  if (!([...NUMERIC_TYPES, 'STRING', 'WSTRING'] as readonly string[]).includes(typeName.toUpperCase())) {
    throw new AddressConversionError(`未知的 Modbus 数据类型：${typeName}`)
  }
  if (typeName.toUpperCase() === 'WSTRING') {
    throw new AddressConversionError('WSTRING（UTF-16 字符串）没有 plc4x-ts 实现，请改用 STRING')
  }
  const dataType = plcDataType(typeName, text)

  let unitId: number | undefined
  let format: PlcDataFormat | undefined
  const seen = new Set<string>()
  for (const item of (match[6] ?? '').split(',').map((value) => value.trim()).filter(Boolean)) {
    const pair = /^(unit-id|byte-order):\s*(\d+|'[^']*'|"[^"]*")$/.exec(item)
    // 正则的两个捕获组在匹配成功时必然存在（`(unit-id|byte-order)` 与值都是必需组），
    // 但 `noUncheckedIndexedAccess` 下 `pair[1]` / `pair[2]` 的类型是 `string | undefined`。
    // 取到局部量再判空，比在四处写 `!` 更经得起后续改动。
    const option = pair?.[1]
    const rawValue = pair?.[2]
    if (option === undefined || rawValue === undefined || seen.has(option)) {
      throw new AddressConversionError(`Modbus 地址选项不合法或重复：${item}`)
    }
    seen.add(option)
    if (option === 'unit-id') {
      const parsedUnitId = Number(rawValue)
      if (!Number.isInteger(parsedUnitId) || parsedUnitId < 0 || parsedUnitId > 255) {
        throw new AddressConversionError(`从站地址必须在 0 至 255：${rawValue}`)
      }
      unitId = parsedUnitId
    } else {
      format = byteOrderToFormat(rawValue.slice(1, -1))
    }
  }
  const stringLength = match[5] === undefined ? 20 : Number(match[5])
  if (dataType === 'string' && (!Number.isInteger(stringLength) || stringLength < 1)) {
    throw new AddressConversionError(`字符串长度不合法：${text}`)
  }
  // 平台点位表用「区内一基」，plc4x-ts 的命名区写法是零基。
  const body = `${area}:${offset}`
  return {
    address: `${prefixes(unitId, format)}${body}`,
    dataType,
    length: dataType === 'string' ? stringLength : count,
    ...(format === undefined ? {} : { dataFormat: format }),
  }
}

/** S7：`%DB1.DBW0:INT` / `%M20.1:BOOL` → plc4x-ts 的 `DB1.0` / `M20.1`。 */
function convertS7(text: string, direction: AddressDirection): ConvertedPoint {
  const db = /^%?DB(\d+)(?:\.DB[XBWD]?|:)(\d+)(?:\.([0-7]))?(?:\[0\.\.(\d+)\])?:([A-Z]+)$/.exec(text)
  const other = /^%?([MIQ])[XBWD]?(\d+)(?:\.([0-7]))?(?:\[0\.\.(\d+)\])?:([A-Z]+)$/.exec(text)
  const match = db ?? other
  if (match === null) {
    throw new AddressConversionError(`无法识别的 S7 地址：${text}（示例：%DB1.DBW0:INT / %M20.1:BOOL）`)
  }
  // 两种写法的分组：1=区(DB 时为块号)，2=偏移，3=位号，4=数组上界，5=类型。
  const typeName = String(match[5] ?? '')
  if (!(NUMERIC_TYPES as readonly string[]).includes(typeName)) {
    throw new AddressConversionError(`S7 地址的数据类型不受支持：${typeName}`)
  }
  const bitText = match[3]
  if (bitText !== undefined && typeName !== 'BOOL') {
    throw new AddressConversionError(`非 BOOL 点位不能带位偏移：${text}`)
  }
  const countText = match[4]
  const count = countText === undefined ? 1 : Number(countText) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw new AddressConversionError(`S7 数组长度不合法：${text}`)
  }
  const dataType = plcDataType(typeName, text)
  const offset = Number(match[2])
  const bit = bitText === undefined ? '' : `.${bitText}`
  // DBW/DBD/DBX 后缀只影响可读性，宽度由 dataType 决定；plc4x-ts 解析 `DB1.0.7` 即可。
  const address = db === null
    ? `${match[1]}${offset}${bit}`
    : `DB${match[1]}.${offset}${bit}`
  void direction // S7 读写地址同形，写权限由平台装配的 writeAddress 决定。
  return { address, dataType, length: count }
}

/**
 * 三菱 MC：`D100:INT` / `X1F:BOOL{station: 2}` → `D100` / `station=2;X1F`。
 * 设备号本身就是零基偏移，没有手册地址换算；十六进制设备保留字母写法。
 */
function convertMelsec(text: string, direction: AddressDirection): ConvertedPoint {
  void direction
  const match = /^([A-Za-z]+)([0-9A-Fa-f]+)(?:\[0\.\.(\d+)\])?(?::([A-Z_]+))?(?:\{([^{}]*)\})?$/.exec(text)
  if (match === null) {
    throw new AddressConversionError(`无法识别的三菱地址：${text}（示例：D100:INT / X1F:BOOL）`)
  }
  const area = (match[1] ?? '').toUpperCase()
  const digits = match[2] ?? ''
  const hex = MELSEC_HEX_AREAS.has(area)
  if (!MELSEC_BIT_AREAS.has(area) && !MELSEC_WORD_AREAS.has(area)) {
    throw new AddressConversionError(`不支持的三菱设备：${area}`)
  }
  if (hex ? !/^[0-9A-Fa-f]+$/.test(digits) : !/^\d+$/.test(digits)) {
    throw new AddressConversionError(`三菱设备 ${area} 的编号格式不合法：${digits}`)
  }
  const offset = Number.parseInt(digits, hex ? 16 : 10)
  if (!Number.isSafeInteger(offset) || offset > 0xffffff) {
    throw new AddressConversionError(`三菱设备号必须在 0..16777215：${digits}`)
  }
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw new AddressConversionError(`三菱数组长度不合法：${text}`)
  }
  const typeName = match[4] ?? (MELSEC_BIT_AREAS.has(area) ? 'BOOL' : 'INT')
  const dataType = plcDataType(typeName, text)
  if (MELSEC_BIT_AREAS.has(area) ? dataType !== 'bool' : dataType === 'bool') {
    throw new AddressConversionError(`三菱 ${area} 设备只能是${MELSEC_BIT_AREAS.has(area) ? 'BOOL' : '非 BOOL'} 类型：${text}`)
  }
  const station = addressOption(match[5], 'station')
  if (station !== undefined && (!Number.isInteger(station) || station < 0 || station > 255)) {
    throw new AddressConversionError(`三菱站号必须在 0 至 255：${station}`)
  }
  const body = `${area}${hex ? digits.toUpperCase() : String(offset)}`
  return {
    address: `${station === undefined ? '' : `station=${station};`}${body}`,
    dataType,
    length: count,
  }
}

/**
 * 欧姆龙 FINS：`DM100:FLOAT32` / `D100.3:BOOL` → `D100` / `D100.3`。
 * 节点号属于连接配置，地址文本里不带；别名（DM/E/TIM…）归一到驱动认识的区名。
 */
function convertOmron(text: string, direction: AddressDirection): ConvertedPoint {
  void direction
  const match = /^([A-Za-z]+)(\d+)(?:\.(\d+))?(?:\[0\.\.(\d+)\])?(?::([A-Z_]+))?$/.exec(text)
  if (match === null) {
    throw new AddressConversionError(`无法识别的欧姆龙地址：${text}（示例：DM100:FLOAT32 / D100.3:BOOL）`)
  }
  const name = (match[1] ?? '').toUpperCase()
  const area = OMRON_ALIASES[name] ?? name
  if (!OMRON_AREAS.has(area)) {
    throw new AddressConversionError(`不支持的欧姆龙区：${name}`)
  }
  const offset = Number(match[2])
  if (!Number.isSafeInteger(offset) || offset > 0xffff) {
    throw new AddressConversionError(`欧姆龙字地址必须在 0..65535：${match[2] ?? ''}`)
  }
  const bitText = match[3]
  const bit = bitText === undefined ? undefined : Number(bitText)
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > 15)) {
    throw new AddressConversionError(`欧姆龙位号必须在 0..15：${bitText ?? ''}`)
  }
  const count = match[4] === undefined ? 1 : Number(match[4]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw new AddressConversionError(`欧姆龙数组长度不合法：${text}`)
  }
  const typeName = match[5] ?? (bit === undefined ? 'INT' : 'BOOL')
  const dataType = plcDataType(typeName, text)
  if (bit === undefined && dataType === 'bool') {
    throw new AddressConversionError(`欧姆龙 BOOL 点位必须写到位号，例如 D100.3:BOOL：${text}`)
  }
  if (bit !== undefined && dataType !== 'bool') {
    throw new AddressConversionError(`欧姆龙带位号的地址只能是 BOOL：${text}`)
  }
  return {
    address: `${area}${offset}${bit === undefined ? '' : `.${bit}`}`,
    dataType,
    length: count,
  }
}

/**
 * GE SRTP：`R1:INT` / `I1:BOOL` → `R1` / `I1`。
 * 编号在平台和 plc4x-ts 两侧都是 PLC 侧的 1 起写法，由驱动内部减 1，原样透传。
 */
function convertGe(text: string, direction: AddressDirection): ConvertedPoint {
  void direction
  const match = /^([A-Za-z]+)(\d+)(?:\[0\.\.(\d+)\])?(?::([A-Z_]+))?$/.exec(text)
  if (match === null) {
    throw new AddressConversionError(`无法识别的 GE 地址：${text}（示例：R1:INT / I1:BOOL）`)
  }
  const area = (match[1] ?? '').toUpperCase()
  const number = Number(match[2])
  if (!GE_BIT_AREAS.has(area) && !GE_WORD_AREAS.has(area)) {
    throw new AddressConversionError(`不支持的 GE 区：${area}`)
  }
  if (!Number.isSafeInteger(number) || number < 1 || number > 65536) {
    throw new AddressConversionError(`GE 地址编号必须在 1..65536：${match[2] ?? ''}`)
  }
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw new AddressConversionError(`GE 数组长度不合法：${text}`)
  }
  const dataType = plcDataType(match[4] ?? 'INT', text)
  if (GE_WORD_AREAS.has(area) && dataType === 'bool') {
    throw new AddressConversionError(`GE 的 ${area} 区只能按字访问，不能是 BOOL：${text}`)
  }
  return { address: `${area}${number}`, dataType, length: count }
}

/** plc4x-ts 已实现的 15 个协议 key 都接通了点位地址转换。 */
export function supportsPointAddress(protocol: PlcProtocol): boolean {
  return (PLC4X_PROTOCOLS as readonly string[]).includes(protocol)
}

/** 按协议把平台地址转成 plc4x-ts 点位。 */
export function convertPointAddress(
  address: string,
  protocol: PlcProtocol,
  direction: AddressDirection,
): ConvertedPoint {
  const text = address.trim()
  if (text === '') throw new AddressConversionError('点位地址为空')
  if (!supportsPointAddress(protocol)) {
    throw new AddressConversionError(`协议 ${protocol} 的地址转换尚未实现：${text}`)
  }
  if (protocol.startsWith('modbus-')) return convertModbus(text, direction, protocol)
  if (protocol.startsWith('siemens-s7')) return convertS7(text, direction)
  if (protocol.startsWith('melsec-mc-')) return convertMelsec(text, direction)
  if (protocol.startsWith('omron-fins-')) return convertOmron(text, direction)
  if (protocol === 'ge-srtp') return convertGe(text, direction)
  throw new AddressConversionError(`协议 ${protocol} 的地址转换尚未实现：${text}`)
}

/**
 * 平台点位 + 方向 → plc4x-ts 点表条目。
 *
 * 刻意**不**把 scale/offset 塞进 tag：平台的换算是 `q*raw² + scale*raw + offset`，
 * plc4x-ts 只支持线性 `raw*scale + bias`，两层都做会重复换算。worker 读回 raw
 * 后按平台公式算工程值，写入时按平台公式逆运算。
 */
export function pointToPlcTag(
  point: Pick<PropertyConfiguration, 'key' | 'readAddress' | 'writeAddress'>,
  protocol: PlcProtocol,
  direction: AddressDirection,
): PlcTag {
  const address = direction === 'write' ? point.writeAddress : point.readAddress
  if (address === undefined || address.trim() === '') {
    throw new AddressConversionError(`属性 ${point.key} 没有可用的${direction === 'write' ? '写入' : '读取'}地址`)
  }
  const converted = convertPointAddress(address, protocol, direction)
  return {
    // 读写地址可能不同；同一个连接上两套 tag 必须分开，否则后注册的会覆盖先注册的。
    id: `${direction}:${point.key}`,
    address: converted.address,
    dataType: converted.dataType,
    length: converted.length,
    ...(converted.dataFormat === undefined ? {} : { dataFormat: converted.dataFormat }),
    access: 'readwrite',
    metadata: { platformAddress: address },
  }
}
