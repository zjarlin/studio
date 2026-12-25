/**
 * Apache PLC4X 风格的点位地址 → 本包驱动认识的地址 + 点表条目。
 *
 * ## 为什么这段逻辑在库里，而不在业务包里
 *
 * 平台存进数据库的点位地址是 PLC4X 语法（`holding-register:419:REAL{unit-id: 7,
 * byte-order: 'LITTLE_ENDIAN'}`、`%DB1.DBW0:INT`、`D100:INT`、`R1:INT`），而驱动认识的
 * 是零基的 `holding:418` / `DB1.0` / `D100` / `R1`。这段「同一种协议、两套记法」的
 * 换算**完全由协议知识决定**：区名、一基/零基、位打包、数据类型别名、字节序记法，
 * 没有一条与租户、设备、采集计划有关。
 *
 * 早先它住在业务包（`iot-assembly/backend/runtime/address-converter.ts`），代价是：
 * 任何别的采集入口（试用页、网关、外部 SDK）都必须复制一份，而两份副本漂移的症状
 * 是「同一个地址在两条链路上读出来不是一个值」——没有任何报错。
 *
 * ## 与 `PlcTag` 的分工
 *
 * - 本文件只回答「这串平台地址落在哪个协议位置、是什么类型、几个元素」；
 * - 工程换算（`q·raw²+scale·raw+offset`）在 `engineering.ts`，**不**塞进 `PlcTag`：
 *   `PlcTag.scale/bias` 是协议封装自带的线性换算，两层都做会重复换算。
 *
 * ## 输入输出形状
 *
 * 输入是 `readAddress` / `writeAddress` 两个字符串（同一台设备的读写地址可能不同），
 * 输出是 `PlcTag`（含身份 `id`）。身份由调用方给（`read:xxx` / `write:xxx`），
 * 因为「哪个点位」是业务事实，不是协议事实。
 */
import type { PlcDataType } from "./types.ts"
import { PLC_WORD_MAX_BIT, plcDataTypeSpec } from "./types.ts"
import type { PlcDataFormat } from "./byte-order.ts"
import type { PlcTag } from "./tag.ts"
import { parsePlcDataFormat } from "./byte-order.ts"
import { PlcError } from "./errors.ts"
import { isPlcProtocolName, type PlcProtocolName } from "./protocols.ts"
import { normalizeProtocolName } from "./uri.ts"
import { PLC_AREA_LIMITS, plcAreaAliasesOf, plcAreaOf } from "./plc-areas.ts"
import { S7_ADDRESS_LIMITS } from "./plc-point-areas.ts"
import { mewtocolAreaSpecOf } from "./mewtocol.ts"
import { parseBacnetAddressParts } from "./bacnet.ts"
import { mtsicsAddressSpecOf } from "./mtsics.ts"
import { parseAbTagText } from "./ab.ts"
import { parseFanucAddressParts } from "./fanuc.ts"
import { parseCanAddressParts } from "./can.ts"
import { modbusAreaNameOf, modbusAreaSpecOf, modbusDriverAreaOf } from "./modbus.ts"

/** 地址方向。同一个点位读/写地址可以不同，换算规则也因此有差异（输入区不可写）。 */
export type PlcAddressDirection = "read" | "write"

/** 换算结果：驱动认识的地址串 + 解码所需的类型与长度。 */
export interface ConvertedPlcPoint {
  /** 驱动认识的地址串。 */
  readonly address: string
  readonly dataType: PlcDataType
  /** 元素个数；数组点位是 `[0..n]` 里的 n+1。 */
  readonly length: number
  readonly dataFormat?: PlcDataFormat
}

/**
 * 类型名表只有一份（`shared/types.ts` 的 `PLC_DATA_TYPE_SPECS`）。
 *
 * 这里刻意不保留第二份别名表：早先换算与前端表单各有一份，于是 `FLOAT32` 在一边
 * 认得出、在另一边认不出，`WSTRING` 在一边被拒、在另一边能存 —— 症状是「地址看着
 * 没问题，采集一直是 bad」，没有任何报错。
 */
function plcDataType(name: string, address: string): PlcDataType {
  const spec = plcDataTypeSpec(name)
  if (spec === undefined) {
    throw invalid(address, `地址 ${address} 的数据类型 ${name} 没有 plc4x-ts 对应实现`)
  }
  if (spec.unsupported === true) {
    throw invalid(address, `${spec.name}（UTF-16 字符串）没有 plc4x-ts 实现，请改用 STRING`)
  }
  return spec.type
}

/** 地址里出现过的类型名是否被本包认识（含别名与尚未实现的 `WSTRING`）。 */
function knownTypeName(name: string): boolean {
  return plcDataTypeSpec(name) !== undefined
}

/** 换算失败统一从这里抛：`code` 固定 `INVALID_ADDRESS`，原文进 `detail`。 */
function invalid(raw: string, message: string): PlcError {
  return new PlcError({ code: "INVALID_ADDRESS", message, detail: { address: raw } })
}

/** 读取平台地址 `{}` 选项里的整数，如 `{station: 2}`。 */
function addressOption(options: string | undefined, name: string): number | undefined {
  for (const item of (options ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
    const pair = /^([a-z][\w-]*):\s*(\d+)$/iu.exec(item)
    if (pair?.[1]?.toLowerCase() === name) return Number(pair[2])
  }
  return undefined
}

/**
 * 平台/前端的字节序名 → 本包四字母记法。
 *
 * 只委托 `parsePlcDataFormat()`（唯一换算表）：Kotlin 枚举 `LITTLE_ENDIAN`、
 * 现场口语 `big-endian-byte-swap`、本包 `ABCD` 都从那一份认。认不出来**报错**——
 * 地址里显式写了字节序却被静默忽略，现场只会看到「读数高低字节颠倒」。
 */
function dataFormatOf(text: string, raw: string): PlcDataFormat {
  const format = parsePlcDataFormat(text)
  if (format === undefined) throw invalid(raw, `未知的字节序：${text}`)
  return format
}

function prefixes(station: number | undefined, format: PlcDataFormat | undefined): string {
  let out = ""
  if (station !== undefined) out += `s=${station};`
  if (format !== undefined) out += `format=${format};`
  return out
}

/** Modbus：平台一基区内偏移 → 本包零基偏移。 */
function convertModbus(
  text: string,
  direction: PlcAddressDirection,
  protocol: PlcProtocolName,
): ConvertedPlcPoint {
  const packed = /^(holding-register|input-register):(\d+)\.(\d+)$/u.exec(text)
  if (packed !== null) {
    const offset = Number(packed[2]) - 1
    const bit = Number(packed[3])
    if (offset < 0 || bit < 0 || bit > PLC_WORD_MAX_BIT) {
      throw invalid(text, `Modbus 取位地址不合法：${text}`)
    }
    if (direction === "write" && packed[1] === "input-register") {
      throw invalid(text, `输入寄存器不支持写入：${text}`)
    }
    // 区名 → 驱动短名的映射只有区表那一份（`modbusDriverAreaOf()`）。
    const driverArea = modbusDriverAreaOf(String(packed[1] ?? ""))
    if (driverArea === undefined) {
      throw invalid(text, `未知的 Modbus 存储区：${packed[1] ?? ""}`)
    }
    return {
      address: `${driverArea}:${offset}.${bit}`,
      dataType: "bool",
      length: 1,
    }
  }

  const named =
    /^(coil|discrete-input|holding-register|input-register):(\d+)(?:\[0\.\.(\d+)\])?(?::([A-Za-z_0-9]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/u.exec(text)
  const alias =
    /^([0134])x?(\d{4,5})(?:\[0\.\.(\d+)\])?(?::([A-Za-z_0-9]+)(?:\((\d+)\))?)?(?:\{([^{}]*)\})?$/u.exec(text)
  const match = named ?? alias
  if (match === null) {
    throw invalid(
      text,
      `无法识别的 Modbus 地址：${text}（示例：holding-register:1:INT / coil:1:BOOL）`,
    )
  }
  const areaKey = String((named === null ? match[1] : named[1]) ?? "")
  // 区名归一（含手册数字段 `4`/`3`/`1`/`0` 与驱动短名）与短名映射都只在 `modbus.ts`：
  // 这里再维护一张 `MODBUS_AREA` 表的话，新增区时两处会各改一半。
  const areaName = modbusAreaNameOf(areaKey)
  if (areaName === undefined) {
    throw invalid(text, `未知的 Modbus 存储区：${areaKey}`)
  }
  const areaSpec = modbusAreaSpecOf(areaName)
  if (areaSpec === undefined) {
    throw invalid(text, `未知的 Modbus 存储区：${areaKey}`)
  }
  const area = areaSpec.driver
  const offset = Number(match[2]) - 1
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  const bitArea = areaSpec.bit === true
  const typeName = match[4] ?? (bitArea ? "BOOL" : "INT")
  if (offset < 0 || !Number.isInteger(count) || count < 1) {
    throw invalid(text, `Modbus 偏移或数组长度不合法：${text}`)
  }
  if (direction === "write" && areaSpec.writable !== true) {
    throw invalid(text, `离散输入 / 输入寄存器不支持写入：${text}`)
  }
  if (!knownTypeName(typeName)) {
    throw invalid(text, `未知的 Modbus 数据类型：${typeName}`)
  }
  const dataType = plcDataType(typeName, text)
  if (bitArea && dataType !== "bool") {
    throw invalid(text, `线圈 / 离散输入只支持 BOOL：${text}`)
  }

  let unitId: number | undefined
  let format: PlcDataFormat | undefined
  const seen = new Set<string>()
  for (const item of (match[6] ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
    const pair = /^(unit-id|byte-order):\s*(\d+|'[^']*'|"[^"]*")$/u.exec(item)
    // 正则的两个捕获组在匹配成功时必然存在，但 `noUncheckedIndexedAccess` 下
    // `pair[1]` / `pair[2]` 的类型是 `string | undefined`；取到局部量再判空。
    const option = pair?.[1]
    const rawValue = pair?.[2]
    if (option === undefined || rawValue === undefined || seen.has(option)) {
      throw invalid(text, `Modbus 地址选项不合法或重复：${item}`)
    }
    seen.add(option)
    if (option === "unit-id") {
      const parsedUnitId = Number(rawValue)
      if (!Number.isInteger(parsedUnitId) || parsedUnitId < 0 || parsedUnitId > 255) {
        throw invalid(text, `从站地址必须在 0 至 255：${rawValue}`)
      }
      unitId = parsedUnitId
    } else {
      format = dataFormatOf(rawValue.slice(1, -1), text)
    }
  }
  const stringLength = match[5] === undefined ? 20 : Number(match[5])
  if (dataType === "string" && (!Number.isInteger(stringLength) || stringLength < 1)) {
    throw invalid(text, `字符串长度不合法：${text}`)
  }
  // 平台点位表用「区内一基」，本包的命名区写法是零基。
  return {
    address: `${prefixes(unitId, format)}${area}:${offset}`,
    dataType,
    length: dataType === "string" ? stringLength : count,
    ...(format === undefined ? {} : { dataFormat: format }),
  }
}

/** S7：`%DB1.DBW0:INT` / `%M20.1:BOOL` → 本包的 `DB1.0` / `M20.1`。 */
function convertS7(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  const db = /^%?DB(\d+)(?:\.DB[XBWD]?|:)(\d+)(?:\.([0-7]))?(?:\[0\.\.(\d+)\])?:([A-Z0-9_]+)$/u.exec(text)
  const other = /^%?([MIQ])[XBWD]?(\d+)(?:\.([0-7]))?(?:\[0\.\.(\d+)\])?:([A-Z0-9_]+)$/u.exec(text)
  const match = db ?? other
  if (match === null) {
    throw invalid(text, `无法识别的 S7 地址：${text}（示例：%DB1.DBW0:INT / %M20.1:BOOL）`)
  }
  // 两种写法的分组：1=区(DB 时为块号)，2=偏移，3=位号，4=数组上界，5=类型。
  const typeName = String(match[5] ?? "")
  if (!knownTypeName(typeName)) {
    throw invalid(text, `S7 地址的数据类型不受支持：${typeName}`)
  }
  const dataType = plcDataType(typeName, text)
  const bitText = match[3]
  if (bitText !== undefined && dataType !== "bool") {
    throw invalid(text, `非 BOOL 点位不能带位偏移：${text}`)
  }
  const countText = match[4]
  const count = countText === undefined ? 1 : Number(countText) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw invalid(text, `S7 数组长度不合法：${text}`)
  }
  const offset = Number(match[2])
  // 上界来自 `shared/plc-point-areas.ts`：界面的输入框与这里必须同一组数字，
  // 否则编辑器放行的地址会在换算时被静默接受、由驱动按 3 字节地址字段截断。
  if (!Number.isSafeInteger(offset) || offset > S7_ADDRESS_LIMITS.maxOffset) {
    throw invalid(text, `S7 字节偏移必须在 0..${S7_ADDRESS_LIMITS.maxOffset}：${match[2] ?? ""}`)
  }
  if (db !== null) {
    const block = Number(match[1])
    if (
      !Number.isSafeInteger(block) ||
      block < S7_ADDRESS_LIMITS.minBlock ||
      block > S7_ADDRESS_LIMITS.maxBlock
    ) {
      throw invalid(
        text,
        `S7 数据块编号必须在 ${S7_ADDRESS_LIMITS.minBlock}..${S7_ADDRESS_LIMITS.maxBlock}：${match[1] ?? ""}`,
      )
    }
  }
  const bit = bitText === undefined ? "" : `.${bitText}`
  // DBW/DBD/DBX 后缀只影响可读性，宽度由 dataType 决定；本包解析 `DB1.0.7` 即可。
  const address = db === null ? `${match[1]}${offset}${bit}` : `DB${match[1]}.${offset}${bit}`
  void direction // S7 读写地址同形，写权限由平台装配的 writeAddress 决定。
  return { address, dataType, length: count }
}

/**
 * 三菱 MC：`D100:INT` / `X1F:BOOL{station: 2}` → `D100` / `station=2;X1F`。
 * 设备号本身就是零基偏移，没有手册地址换算；十六进制设备保留字母写法。
 */
function convertMelsec(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  void direction
  const match = /^([A-Za-z]+)([0-9A-Fa-f]+)(?:\[0\.\.(\d+)\])?(?::([A-Z0-9_]+))?(?:\{([^{}]*)\})?$/u.exec(text)
  if (match === null) {
    throw invalid(text, `无法识别的三菱地址：${text}（示例：D100:INT / X1F:BOOL）`)
  }
  const area = (match[1] ?? "").toUpperCase()
  const digits = match[2] ?? ""
  const spec = plcAreaOf("melsec", area)
  if (spec === undefined) {
    throw invalid(text, `不支持的三菱设备：${area}`)
  }
  const hex = spec.hex === true
  if (hex ? !/^[0-9A-Fa-f]+$/u.test(digits) : !/^\d+$/u.test(digits)) {
    throw invalid(text, `三菱设备 ${area} 的编号格式不合法：${digits}`)
  }
  const offset = Number.parseInt(digits, hex ? 16 : 10)
  const limits = PLC_AREA_LIMITS.melsec
  if (!Number.isSafeInteger(offset) || offset < limits.min || offset > limits.max) {
    throw invalid(text, `三菱${limits.label}必须在 ${limits.min}..${limits.max}：${digits}`)
  }
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw invalid(text, `三菱数组长度不合法：${text}`)
  }
  const bitDevice = spec.boolOnly === true
  const typeName = match[4] ?? (bitDevice ? "BOOL" : "INT")
  const dataType = plcDataType(typeName, text)
  if (bitDevice ? dataType !== "bool" : dataType === "bool") {
    throw invalid(
      text,
      `三菱 ${area} 设备只能是${bitDevice ? "BOOL" : "非 BOOL"} 类型：${text}`,
    )
  }
  const station = addressOption(match[5], "station")
  if (station !== undefined && (!Number.isInteger(station) || station < 0 || station > 255)) {
    throw invalid(text, `三菱站号必须在 0 至 255：${station}`)
  }
  return {
    address: `${station === undefined ? "" : `station=${station};`}${area}${hex ? digits.toUpperCase() : String(offset)}`,
    dataType,
    length: count,
  }
}

/**
 * 欧姆龙 FINS：`DM100:FLOAT32` / `D100.3:BOOL` → `D100` / `D100.3`。
 * 节点号属于连接配置，地址文本里不带；别名（DM/E/TIM…）归一到驱动认识的区名。
 */
function convertOmron(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  void direction
  const match = /^([A-Za-z]+)(\d+)(?:\.(\d+))?(?:\[0\.\.(\d+)\])?(?::([A-Z0-9_]+))?$/u.exec(text)
  if (match === null) {
    throw invalid(text, `无法识别的欧姆龙地址：${text}（示例：DM100:FLOAT32 / D100.3:BOOL）`)
  }
  const name = (match[1] ?? "").toUpperCase()
  // 别名（DM/C/WR…）在区表里标了 `aliasOf`，归一只在这里做一次。
  const aliases = plcAreaAliasesOf("omron")
  const area = aliases[name] ?? name
  if (plcAreaOf("omron", area) === undefined) {
    throw invalid(text, `不支持的欧姆龙区：${name}`)
  }
  const offset = Number(match[2])
  const limits = PLC_AREA_LIMITS.omron
  if (!Number.isSafeInteger(offset) || offset < limits.min || offset > limits.max) {
    throw invalid(text, `欧姆龙${limits.label}必须在 ${limits.min}..${limits.max}：${match[2] ?? ""}`)
  }
  const bitText = match[3]
  const bit = bitText === undefined ? undefined : Number(bitText)
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > PLC_WORD_MAX_BIT)) {
    throw invalid(text, `欧姆龙位号必须在 0..${PLC_WORD_MAX_BIT}：${bitText ?? ""}`)
  }
  const count = match[4] === undefined ? 1 : Number(match[4]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw invalid(text, `欧姆龙数组长度不合法：${text}`)
  }
  const typeName = match[5] ?? (bit === undefined ? "INT" : "BOOL")
  const dataType = plcDataType(typeName, text)
  if (bit === undefined && dataType === "bool") {
    throw invalid(text, `欧姆龙 BOOL 点位必须写到位号，例如 D100.3:BOOL：${text}`)
  }
  if (bit !== undefined && dataType !== "bool") {
    throw invalid(text, `欧姆龙带位号的地址只能是 BOOL：${text}`)
  }
  return {
    address: `${area}${offset}${bit === undefined ? "" : `.${bit}`}`,
    dataType,
    length: count,
  }
}

/**
 * GE SRTP：`R1:INT` / `I1:BOOL` → `R1` / `I1`。
 * 编号在平台和本包两侧都是 PLC 侧的 1 起写法，由驱动内部减 1，原样透传。
 */
function convertGe(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  void direction
  const match = /^([A-Za-z]+)(\d+)(?:\[0\.\.(\d+)\])?(?::([A-Z0-9_]+))?$/u.exec(text)
  if (match === null) {
    throw invalid(text, `无法识别的 GE 地址：${text}（示例：R1:INT / I1:BOOL）`)
  }
  const area = (match[1] ?? "").toUpperCase()
  const number = Number(match[2])
  const spec = plcAreaOf("ge", area)
  if (spec === undefined) {
    throw invalid(text, `不支持的 GE 区：${area}`)
  }
  const limits = PLC_AREA_LIMITS.ge
  if (!Number.isSafeInteger(number) || number < limits.min || number > limits.max) {
    throw invalid(text, `GE${limits.label}必须在 ${limits.min}..${limits.max}：${match[2] ?? ""}`)
  }
  const count = match[3] === undefined ? 1 : Number(match[3]) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw invalid(text, `GE 数组长度不合法：${text}`)
  }
  const dataType = plcDataType(match[4] ?? "INT", text)
  if (spec.wordOnly === true && dataType === "bool") {
    throw invalid(text, `GE 的 ${area} 区只能按字访问，不能是 BOOL：${text}`)
  }
  return { address: `${area}${number}`, dataType, length: count }
}

/**
 * 表计协议（DL/T 645、CJ/T 188）的地址换算。
 *
 * 平台地址 = 驱动地址 + 可选 `:TYPE` 后缀，例如 `02010100:INT32`、
 * `s=000000000001;901F.1:INT64`。**不在这里展开默认表号**：表号缺省由驱动按连接参数补，
 * 两处都补就会出现「连接改了、点位地址还钉着旧表号」。
 */
function convertMeter(
  text: string,
  direction: PlcAddressDirection,
  options: {
    readonly pattern: RegExp
    readonly defaultType: string
    readonly label: string
    readonly writable: boolean
    readonly example: string
  },
): ConvertedPlcPoint {
  if (direction === "write" && !options.writable) {
    throw invalid(text, `${options.label} 暂不支持写入（第一期只读）`)
  }
  const match = /^(.*?)(?::([A-Z][A-Z0-9_]*))?$/u.exec(text)
  const body = (match?.[1] ?? text).trim()
  if (!options.pattern.test(body)) {
    throw invalid(text, `${options.label} 地址格式不对（示例：${options.example}）`)
  }
  const typeName = match?.[2]
  const dataType = typeName === undefined ? plcDataType(options.defaultType, text) : plcDataType(typeName, text)
  return { address: body, dataType, length: 1 }
}

/** MEWTOCOL：`DT100:FLOAT32`、`R0:BOOL`、`DT0[0..3]:INT16`，可带 `s=N;` 站号前缀。 */
function convertMewtocol(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  const match =
    /^(?:([A-Za-z]+)=(\d+);)?([A-Za-z]+)(\d+)(?:\[0\.\.(\d+)\])?(?::([A-Z][A-Z0-9_]*))?$/u.exec(
      text,
    )
  if (match === null) {
    throw invalid(text, `MEWTOCOL 地址格式不对（示例：DT100:FLOAT32 / R0:BOOL）`)
  }
  const prefixKey = match[1]
  const prefixStation = match[2]
  if (prefixKey !== undefined) {
    if (prefixKey.toLowerCase() !== "s" && prefixKey.toLowerCase() !== "station") {
      throw invalid(text, `MEWTOCOL 只支持 s= / station= 站号前缀：${prefixKey}=`)
    }
    const station = Number(prefixStation)
    if (!Number.isInteger(station) || station < 1 || station > 99) {
      throw invalid(text, `MEWTOCOL 站号必须在 1..99：${prefixStation}`)
    }
  }
  const areaName = match[3] ?? ""
  const spec = mewtocolAreaSpecOf(areaName)
  if (spec === undefined) throw invalid(text, `不支持的 MEWTOCOL 区：${areaName}`)
  const countText = match[5]
  const count = countText === undefined ? 1 : Number(countText) + 1
  if (!Number.isInteger(count) || count < 1) {
    throw invalid(text, `MEWTOCOL 数组长度不合法：${text}`)
  }
  const typeName = match[6]
  const dataType = spec.bit
    ? plcDataType(typeName ?? "BOOL", text)
    : plcDataType(typeName ?? "UINT16", text)
  if (spec.bit && dataType !== "bool") {
    throw invalid(text, `MEWTOCOL 接点区 ${spec.area} 只能是 BOOL：${text}`)
  }
  if (!spec.bit && dataType === "bool") {
    throw invalid(text, `MEWTOCOL 字区 ${spec.area} 不能按 BOOL 访问：${text}`)
  }
  if (direction === "write" && !spec.writable) {
    throw invalid(text, `MEWTOCOL ${spec.area} 是只读区，不能写入：${text}`)
  }
  const prefix = prefixKey === undefined ? "" : `${prefixKey}=${prefixStation};`
  return {
    address: `${prefix}${areaName}${match[4] ?? ""}`,
    dataType,
    length: count,
  }
}

/** BACnet：`analog-input:1/present-value`，可追加 `:FLOAT32` / `:BOOL` 明确点位类型。 */
function convertBacnet(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  const typed = /^(.*?)(?::([A-Z][A-Z0-9_]*))?$/u.exec(text)
  const body = (typed?.[1] ?? text).trim()
  const typeName = typed?.[2]
  const parts = parseBacnetAddressParts(body)
  if (parts.property.id !== 85) {
    throw invalid(text, `BACnet 平台换算当前只支持 present-value，避免属性类型猜错：${text}`)
  }
  const dataType = plcDataType(
    typeName ?? (parts.objectType.binary ? "BOOL" : "FLOAT32"),
    text,
  )
  if (parts.objectType.binary && dataType !== "bool") {
    throw invalid(text, `BACnet 二进制对象只能是 BOOL：${text}`)
  }
  if (parts.objectType.analog && dataType === "bool") {
    throw invalid(text, `BACnet 模拟量对象不能是 BOOL：${text}`)
  }
  if (parts.objectType.analog && dataType !== "float" && dataType !== "double") {
    throw invalid(text, `BACnet 模拟量 present-value 只能是 FLOAT32 / FLOAT64：${text}`)
  }
  if (direction === "write") {
    if (!parts.objectType.writable) {
      throw invalid(text, `BACnet ${parts.objectType.name} 是输入对象，不能写入：${text}`)
    }
    if (parts.property.id !== 85) {
      throw invalid(text, `BACnet 写操作只支持 present-value：${text}`)
    }
  }
  return { address: parts.canonical, dataType, length: 1 }
}

/** MT-SICS：`net:FLOAT32`、`stable:BOOL`、`tare:FLOAT32`、`zero:BOOL`。 */
function convertMtsics(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  const match = /^([A-Za-z][A-Za-z0-9_-]*)(?::([A-Z][A-Z0-9_]*)(?:\((\d+)\))?)?$/u.exec(text)
  if (match === null) {
    throw invalid(text, `MT-SICS 地址格式不对（示例：net:FLOAT32 / stable:BOOL）`)
  }
  const spec = mtsicsAddressSpecOf(match[1] ?? "")
  if (spec === undefined) throw invalid(text, `不支持的 MT-SICS 点位：${match[1] ?? ""}`)
  if (direction === "read" && !spec.readable) {
    throw invalid(text, `MT-SICS ${spec.name} 是命令点，不能读取：${text}`)
  }
  if (direction === "write" && !spec.writable) {
    throw invalid(text, `MT-SICS ${spec.name} 是只读点，不能写入：${text}`)
  }
  const typeName = match[2]
  if (typeName === undefined) {
    if (spec.kind === "weight" || spec.kind === "tare") {
      return { address: spec.name, dataType: "float", length: 1 }
    }
    if (spec.kind === "status" || spec.kind === "zero" || spec.kind === "tare-clear" || spec.kind === "reset") {
      return { address: spec.name, dataType: "bool", length: 1 }
    }
    return { address: spec.name, dataType: "string", length: 16 }
  }
  const dataType = plcDataType(typeName, text)
  if (spec.kind === "identify" && dataType !== "string") {
    throw invalid(text, `MT-SICS identify 只能是 STRING：${text}`)
  }
  if (dataType === "string") {
    const length = match[3] === undefined ? 16 : Number(match[3])
    if (!Number.isInteger(length) || length < 1) throw invalid(text, `字符串长度不合法：${text}`)
    if (spec.kind !== "identify") throw invalid(text, `MT-SICS ${spec.name} 不是字符串点位：${text}`)
    return { address: spec.name, dataType, length }
  }
  if (spec.kind === "status" || spec.kind === "zero" || spec.kind === "tare-clear" || spec.kind === "reset") {
    if (dataType !== "bool") throw invalid(text, `MT-SICS ${spec.name} 只能是 BOOL：${text}`)
  } else if (dataType !== "float" && dataType !== "double") {
    throw invalid(text, `MT-SICS ${spec.name} 只能是 FLOAT32 / FLOAT64：${text}`)
  }
  return { address: spec.name, dataType, length: 1 }
}

/** EtherNet/IP：CIP 符号 tag，可选 `:INT32` / `:FLOAT32` 后缀明确写入类型码。 */
function convertAb(text: string): ConvertedPlcPoint {
  const parsed = parseAbTagText(text)
  const typeSpec = parsed.type
  if (typeSpec?.dataType === "string") {
    throw invalid(text, "EtherNet/IP STRING 需要固定长度，请使用 FLOAT32/INT32 等原子类型")
  }
  const dataType = typeSpec === undefined
    ? plcDataType("INT32", text)
    : plcDataType(typeSpec.name.toUpperCase(), text)
  return {
    address: typeSpec === undefined ? parsed.tag : `${parsed.tag}:${typeSpec.name.toUpperCase()}`,
    dataType,
    length: 1,
  }
}

/** FANUC：`status:UINT16`、`absolute.0:INT32`、`program_name:STRING(32)`。 */
function convertFanuc(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  if (direction === "write") {
    throw invalid(text, `FANUC DBP 当前只支持读取，不能写入：${text}`)
  }
  const parts = parseFanucAddressParts(text)
  if (parts.field.text === true) {
    if (parts.typeToken !== undefined && parts.typeToken.toUpperCase() !== "STRING") {
      throw invalid(text, `FANUC ${parts.field.name} 只能是 STRING：${text}`)
    }
    const length = parts.stringLength ?? parts.field.maxLength ?? parts.field.width
    return { address: parts.canonical, dataType: "string", length }
  }
  const expected = plcDataType(parts.field.dataType, text)
  const dataType = parts.typeToken === undefined
    ? expected
    : plcDataType(parts.typeToken, text)
  if (dataType !== expected) {
    throw invalid(text, `FANUC ${parts.field.name} 的数据类型必须是 ${parts.field.dataType}：${text}`)
  }
  return { address: parts.canonical, dataType, length: 1 }
}

/** 本包内置的协议是否都有地址换算实现（清单只有一份，见 `protocols.ts`）。 */
export function supportsPlc4xPointAddress(protocol: string): protocol is PlcProtocolName {
  // 兼容判断走归一：旧装配里 `s7` / `siemens-s7` 仍算“地址可换算”，
  // 否则迁移前后的保存校验会在这一步把旧连接判死。
  return isPlcProtocolName(normalizeProtocolName(protocol))
}

/**
 * 平台 PLC4X 地址 → 本包驱动地址 + 点表条目。
 *
 * 入参先走 `normalizeProtocolName()`：平台存量数据里写着 `s7` / `siemens-s7`
 * （Kotlin 目录沿用名）时也要能换算。归一之后 `protocol` 必须是规范协议名，
 * 这里不猜第二套映射。
 */
export function convertPlc4xAddress(
  address: string,
  protocol: string,
  direction: PlcAddressDirection = "read",
): ConvertedPlcPoint {
  const text = address.trim()
  if (text === "") throw invalid(address, "点位地址为空")
  const canonical = normalizeProtocolName(protocol)
  if (!isPlcProtocolName(canonical)) {
    throw invalid(text, `协议 ${protocol} 的地址换算尚未实现：${text}`)
  }
  if (canonical.startsWith("modbus-")) return convertModbus(text, direction, canonical)
  if (canonical.startsWith("siemens-s7")) return convertS7(text, direction)
  if (canonical.startsWith("melsec-mc-")) return convertMelsec(text, direction)
  if (canonical.startsWith("omron-fins-")) return convertOmron(text, direction)
  if (canonical === "ge-srtp") return convertGe(text, direction)
  if (canonical.startsWith("dlt645")) {
    return convertMeter(text, direction, {
      pattern: /^(?:s=\d{1,12};)?(?:ctl|control|[0-9A-Fa-f]{8}(?:\.\d{1,3})?)$/iu,
      defaultType: "UINT32",
      label: "DL/T 645",
      writable: true,
      example: "02010100:INT32 / s=000000000001;00010000 / ctl（跳合闸，写 1 合 0 分）",
    })
  }
  if (canonical.startsWith("cjt188")) {
    return convertMeter(text, direction, {
      pattern: /^(?:s=\d{1,14};)?[0-9A-Fa-f]{4}(?:\.\d{1,3})?$/u,
      defaultType: "UINT64",
      label: "CJ/T 188",
      writable: false,
      example: "901F.1:INT64",
    })
  }
  if (canonical === "mewtocol") return convertMewtocol(text, direction)
  if (canonical === "bacnet") return convertBacnet(text, direction)
  if (canonical === "mtsics") return convertMtsics(text, direction)
  if (canonical === "ab-eth") return convertAb(text)
  if (canonical === "fanuc") return convertFanuc(text, direction)
  if (canonical === "can-tcp" || canonical === "can-udp" || canonical === "can") {
    return convertCan(text, direction)
  }
  throw invalid(text, `协议 ${protocol} 的地址换算尚未实现：${text}`)
}

/**
 * CAN 原始帧：`<帧号>[.x<字节>[.<位>]][#<数据>][:TYPE]`。
 *
 * 平台写法与驱动地址同形（没有「一基/零基」这种手册编号），所以这里只做两件事：
 * 校验帧号形状、把可选类型后缀分离成 `dataType`。类型缺省按 `UINT16`（16 位网关
 * 数据域最常见的两字节量）；`bytes` 点位给整帧 8 字节用。
 */
function convertCan(text: string, direction: PlcAddressDirection): ConvertedPlcPoint {
  if (direction === "write" && text.includes("#")) {
    throw invalid(text, `CAN 写地址不能带 # 数据域：${text}`)
  }
  const colon = text.lastIndexOf(":")
  let addressText = text
  let typeText: string | undefined
  if (colon > 0) {
    const tail = text.slice(colon + 1).trim()
    if (knownTypeName(tail)) {
      addressText = text.slice(0, colon).trim()
      typeText = tail
    }
  }
  let parts
  try {
    parts = parseCanAddressParts(addressText)
  } catch (error) {
    throw invalid(text, `CAN 地址不合法：${error instanceof Error ? error.message : String(error)}`)
  }
  if (parts.byte !== undefined && parts.bit !== undefined) {
    // `.x<i>.<b>` 是帧内取位，只能按 bool 解释。
    if (typeText !== undefined && plcDataType(typeText, text) !== "bool") {
      throw invalid(text, `CAN 取位地址只能是 BOOL：${text}`)
    }
    return { address: parts.canonical, dataType: "bool", length: 1 }
  }
  const dataType = typeText === undefined ? (parts.data === undefined ? "uint16" : "bytes") : plcDataType(typeText, text)
  if (parts.data !== undefined && dataType !== "bytes") {
    throw invalid(text, `CAN 带 # 数据域的地址只能按 BYTES 解码：${text}`)
  }
  const length = parts.data !== undefined ? 1 : 1
  return { address: parts.canonical, dataType, length }
}

/**
 * 平台点位（读写地址 + 身份）→ `PlcTag`。
 *
 * 读写地址可能不同，所以 `id` 必须由调用方带方向：同一个连接上两套 tag 无法同名，
 * 否则后注册的会覆盖先注册的。
 *
 * 刻意**不**把工程换算塞进 tag：`PlcTag.scale/bias` 是协议封装自带的线性换算，
 * 而平台的换算是 `q·raw²+scale·raw+offset`（见 `engineering.ts`），两层都做会重复换算。
 */
export function plc4xPointTag(input: {
  readonly id: string
  readonly address: string | null | undefined
  readonly protocol: string
  readonly direction?: PlcAddressDirection
}): PlcTag {
  const direction = input.direction ?? "read"
  const address = input.address
  if (typeof address !== "string" || address.trim() === "") {
    throw invalid("", `点位 ${input.id} 没有可用的${direction === "write" ? "写入" : "读取"}地址`)
  }
  const converted = convertPlc4xAddress(address, input.protocol, direction)
  return {
    id: input.id,
    address: converted.address,
    dataType: converted.dataType,
    length: converted.length,
    ...(converted.dataFormat === undefined ? {} : { dataFormat: converted.dataFormat }),
    access: "readwrite",
    metadata: { platformAddress: address },
  }
}
