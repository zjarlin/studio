import {
  createAddress,
  invalidAddress,
  type PlcAddress,
  type PlcAddressDefaults,
} from "../../../shared/address.ts"
import { isPlcDataFormat, type PlcDataFormat } from "../../../shared/byte-order.ts"
import { PLC_WORD_MAX_BIT } from "../../../shared/types.ts"
import {
  MODBUS_AREA_SPECS,
  MODBUS_DRIVER_AREAS,
  modbusAreaSpecOf,
  type ModbusDriverArea,
} from "../../../shared/modbus.ts"

/**
 * Modbus 功能区（驱动内部短名）。
 *
 * 用名字而不是「1/2/3/4 区」：现场口头的「3 区」「4 区」与功能码 3/4 的对应关系
 * 在不同厂家的手册里是反的，只有 `holding`/`input` 这种名字不会歧义。
 *
 * 短名与读功能码都从 `shared/modbus.ts` 的区表派生：那张表同时被平台地址换算、
 * 点位编辑器、传统引用号口径使用。这里再抄一份的话，新增区时只改一处，
 * 症状是「界面能配、驱动解析成另一个区」，而质量仍是 good。
 */
export const MODBUS_AREAS: readonly ModbusArea[] = MODBUS_DRIVER_AREAS

export type ModbusArea = ModbusDriverArea

/** 区 ↔ 读功能码。写功能码由 `writeCode` 显式给或按区推导。 */
const AREA_READ_CODE: Record<ModbusArea, number> = Object.fromEntries(
  MODBUS_AREA_SPECS.map((spec) => [spec.driver, spec.readCode]),
) as Record<ModbusArea, number>

/**
 * 手册记法的区段起点（`40001` 等）。从共享表的 `referenceBase` 推，
 * **不要**在这里另写 40001/30001/10001 —— 界面上的「寄存器编号」与驱动解析
 * 必须同一组数字，差一位的症状是「配了 40001，读的却是 40002」。
 */
const MANUAL_DISCRETE = modbusAreaSpecOf("discrete-input")?.referenceBase ?? 0
const MANUAL_INPUT = modbusAreaSpecOf("input-register")?.referenceBase ?? 0
const MANUAL_HOLDING = modbusAreaSpecOf("holding-register")?.referenceBase ?? 0

const CODE_AREA: Record<number, ModbusArea> = {
  1: "coil",
  2: "discrete",
  3: "holding",
  4: "input",
  5: "coil",
  6: "holding",
  15: "coil",
  16: "holding",
  22: "holding",
}

/** 支持的功能码（与上游一致；漏一个就会在某个点位上抛「不支持」而不是静默读错）。 */
export const MODBUS_FUNCTION_CODES = [1, 2, 3, 4, 5, 6, 15, 16, 22] as const

export interface ModbusAddressExtra {
  readonly functionCode?: number
  readonly writeCode?: number
  readonly dataFormat?: PlcDataFormat
}

/**
 * 解析 Modbus 地址。支持两种写法，**两种都要能读**：
 *
 * 1. 手册写法：`40001`、`30005`、`10001`、`1`、`40001.3`（寄存器内第 3 位）；
 * 2. 显式写法：`holding:0`、`input:4`、`coil:0`、`discrete:0`；
 *
 * 前缀（分号分隔，与上游一致，可任意顺序、可重复覆盖）：
 * - `s=2`   站号
 * - `x=3`   读功能码（决定 `holding`/`input` 等区）
 * - `w=6`   写功能码
 * - `format=DCBA`  该地址的字节序（覆盖连接默认）
 *
 * 例：`s=1;x=3;format=DCBA;40001.0`
 */
export function parseModbusAddress(
  raw: string,
  defaults: PlcAddressDefaults & { readonly functionCode?: number } = {},
  protocol = "modbus-tcp",
): PlcAddress {
  const parsed = parsePrefixes(raw)
  const text = parsed.rest
  const options: Record<string, string | number> = {}
  if (parsed.station !== undefined) options.station = parsed.station
  if (parsed.writeCode !== undefined) options.writeCode = parsed.writeCode
  if (parsed.format !== undefined) options.format = parsed.format

  const { area, offset, bit, zeroBased, functionCode } = parseBody(text, raw, {
    functionCode: parsed.functionCode ?? defaults.functionCode ?? 3,
    zeroBased: defaults.zeroBased ?? true,
    ...(parsed.functionCode === undefined ? {} : { explicitFunctionCode: parsed.functionCode }),
  })
  options.functionCode = functionCode
  return createAddress(
    {
      protocol,
      raw,
      area,
      offset,
      zeroBased,
      ...(bit === undefined ? {} : { bit }),
      ...(parsed.station === undefined ? {} : { station: parsed.station }),
      options,
    },
    defaults,
  )
}

interface Body {
  readonly area: ModbusArea
  readonly offset: number
  readonly bit?: number | undefined
  readonly zeroBased: boolean
  readonly functionCode: number
}

function parseBody(
  text: string,
  raw: string,
  context: {
    readonly functionCode: number
    readonly zeroBased: boolean
    /** 地址里显式写了 `x=`：功能码优先，不再按手册数字段猜区。 */
    readonly explicitFunctionCode?: number
  },
): Body {
  const trimmed = text.trim()
  if (trimmed.length === 0) throw invalidAddress(raw, "地址为空")

  const named = /^(coil|discrete|input|holding)\s*:\s*(\d+)(?:\.(\d+))?$/u.exec(trimmed)
  if (named !== null) {
    const area = named[1] as ModbusArea
    const offset = Number(named[2])
    const bit = named[3] === undefined ? undefined : Number(named[3])
    assertBit(raw, bit)
    return {
      area,
      offset,
      ...(bit === undefined ? {} : { bit }),
      zeroBased: true,
      functionCode: AREA_READ_CODE[area],
    }
  }

  const numbered = /^(\d+)(?:\.(\d+))?$/u.exec(trimmed)
  if (numbered === null) {
    throw invalidAddress(raw, "无法识别的 Modbus 地址，示例：40001 / holding:0 / coil:5")
  }
  const value = Number(numbered[1])
  const bit = numbered[2] === undefined ? undefined : Number(numbered[2])
  assertBit(raw, bit)

  // 显式功能码优先于手册段的猜测：现场点表写 `x=1;40001` 的意思是
  // 「按 1 号功能码（线圈）读第 40001 个位」，这里的数字是设备侧原值，不减 40001。
  if (context.explicitFunctionCode !== undefined) {
    const area = CODE_AREA[context.explicitFunctionCode] ?? "holding"
    const offset = context.zeroBased ? value : value - 1
    return finish(area, offset, bit, context.zeroBased, context.explicitFunctionCode)
  }

  // 手册写法：区由数字段决定，段内偏移从 0 起（40001 → 0）。
  if (value >= MANUAL_HOLDING) return finish("holding", value - MANUAL_HOLDING, bit, false, 3)
  if (value >= MANUAL_INPUT) return finish("input", value - MANUAL_INPUT, bit, false, 4)
  if (value >= MANUAL_DISCRETE) {
    return finish("discrete", value - MANUAL_DISCRETE, bit, false, 2)
  }
  if (value > 9999) throw invalidAddress(raw, "地址超出 Modbus 手册范围（1..49999）")

  // 小数段是「设备地址」写法：由功能码/默认值决定区，偏移不减一。
  const area = CODE_AREA[context.functionCode] ?? "holding"
  return finish(
    area,
    context.zeroBased ? value : value - 1,
    bit,
    context.zeroBased,
    context.functionCode,
  )
}

function finish(
  area: ModbusArea,
  offset: number,
  bit: number | undefined,
  zeroBased: boolean,
  functionCode: number,
): Body {
  // `bit` 是可选字段：`undefined` 要**缺键**而不是写成 `bit: undefined`
  // （宿主与包的 tsconfig 都开了 `exactOptionalPropertyTypes`）。
  return {
    area,
    offset,
    ...(bit === undefined ? {} : { bit }),
    zeroBased,
    functionCode,
  }
}

function assertBit(raw: string, bit: number | undefined): void {
  if (bit !== undefined && (!Number.isInteger(bit) || bit < 0 || bit > PLC_WORD_MAX_BIT)) {
    throw invalidAddress(raw, `寄存器内位号必须在 0..${PLC_WORD_MAX_BIT}`)
  }
}

interface Prefixes {
  readonly rest: string
  readonly station?: number
  readonly functionCode?: number
  readonly writeCode?: number
  readonly format?: string
}

/** 逐个剥 `key=value;` 前缀。`text` 只被裁剪一次，剩下的原样交给 `parseBody`。 */
function parsePrefixes(raw: string): Prefixes {
  let text = raw.trim()
  let station: number | undefined
  let functionCode: number | undefined
  let writeCode: number | undefined
  let format: string | undefined
  for (;;) {
    const match = /^([^;=]+)=([^;]+);(.*)$/su.exec(text)
    if (match === null) break
    const key = (match[1] ?? "").toLowerCase()
    const value = (match[2] ?? "").trim()
    text = match[3] ?? ""
    if (key === "s") station = toInt(raw, "s", value)
    else if (key === "x") {
      functionCode = toInt(raw, "x", value)
      if (!(MODBUS_FUNCTION_CODES as readonly number[]).includes(functionCode)) {
        throw invalidAddress(raw, `不支持的功能码 x=${functionCode}`)
      }
    } else if (key === "w") writeCode = toInt(raw, "w", value)
    else if (key === "format") {
      const upper = value.toUpperCase()
      if (!isPlcDataFormat(upper)) throw invalidAddress(raw, `字节序必须是 ABCD/BADC/CDAB/DCBA`)
      format = upper
    } else throw invalidAddress(raw, `未知前缀 ${key}=`)
  }
  return {
    rest: text,
    ...(station === undefined ? {} : { station }),
    ...(functionCode === undefined ? {} : { functionCode }),
    ...(writeCode === undefined ? {} : { writeCode }),
    ...(format === undefined ? {} : { format }),
  }
}

function toInt(raw: string, key: string, value: string): number {
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) throw invalidAddress(raw, `前缀 ${key}= 需要整数`)
  return parsed
}

/** 区 → 读功能码（写用）。 */
export function readCodeFor(area: string | undefined): number {
  return AREA_READ_CODE[(area ?? "holding") as ModbusArea] ?? 3
}

/** 驱动短名 → 区表条目。短名与平台规范名不是一套（`discrete` vs `discrete-input`）。 */
const SPEC_BY_DRIVER = new Map(MODBUS_AREA_SPECS.map((spec) => [spec.driver, spec]))

export function isBitArea(area: string | undefined): boolean {
  // 位区判据来自区表（`bit` 字段）：驱动短名 `discrete` / `coil` 与平台规范名
  // `discrete-input` 分属两套词汇，两边各写一份区名对的症状是「位区配成 INT
  // 读回一段错位数据」。
  return area !== undefined && SPEC_BY_DRIVER.get(area as ModbusArea)?.bit === true
}
