import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress, invalidAddress, unsupportedAddress } from "../../../shared/address.ts"

/**
 * DL/T 645 的地址语法（2007 版）。
 *
 * ```
 * <DI8>[.<字段序号>]
 * s=<表号>;<DI8>[.<字段序号>]
 * ```
 *
 * - `DI8`：8 位十六进制数据标识，低字节先传是**帧内**的事，地址里按人工习惯写成
 *   `02010100`（A 相电压）。1997 版的 2 字节标识**不支持**，见 `parseDlt645Address()`。
 * - `.字段序号`：仅在 `DI` 含 `FFH` 数据块时有用，按「点位类型宽度」步进。
 *   例如 `0001FF00.1` + `uint32` = 数据块里的第二段 4 字节。
 * - `s=`：表号，覆盖连接级 `meter-address`。一条 485 总线挂多块表时靠它区分。
 *
 * 表号为什么在地址里而不是连接里：一条总线是**一条**物理链路（一个串口、一把串行锁），
 * 表号是「这一帧打给谁」。放进连接参数就等于一表一连接，多表必然并发抢总线。
 */
export interface Dlt645AddressOptions {
  /** `data` = 读/写数据项；`control` = 跳合闸类控制命令（没有 DI）。 */
  readonly kind: Dlt645AddressKind
  /** 规范化的 8 位大写十六进制 DI。控制地址固定 `00000000`。 */
  readonly di: string
  /** 规范化后的 12 位表号（BCD 十进制串，左补 0）。 */
  readonly meter: string
  /** 数据块内字段序号，单 DI 恒为 0。 */
  readonly field: number
}

export type Dlt645AddressKind = "data" | "control"

/** 控制地址的关键字。跳合闸不带数据标识，写 `ctl` 就够。 */
const CONTROL_TOKENS: ReadonlySet<string> = new Set(["ctl", "control"])

const DI_PATTERN = /^[0-9A-Fa-f]{8}$/u
const METER_PATTERN = /^\d{1,12}$/u

/** 表号规范化：左补 0 到 12 位。 */
export function normalizeDlt645Meter(text: string): string {
  const trimmed = text.trim()
  if (!METER_PATTERN.test(trimmed)) {
    throw invalidAddress(text, "表号必须是 1–12 位十进制数字")
  }
  return trimmed.padStart(12, "0")
}

/** 表号 → 6 字节 BCD，低字节在前（A0 是表号最低两位）。 */
export function dlt645MeterBytes(meter: string): Uint8Array {
  const digits = normalizeDlt645Meter(meter)
  const out = new Uint8Array(6)
  for (let index = 0; index < 6; index += 1) {
    // 从最低两位往前取：12 位 → 6 组，反向填入 A0..A5。
    const pair = digits.slice(12 - (index + 1) * 2, 12 - index * 2)
    out[index] = Number.parseInt(pair, 16)
  }
  return out
}

/** 6 字节 BCD → 12 位表号串（日志、错误详情用）。 */
export function dlt645MeterText(bytes: Uint8Array): string {
  let text = ""
  for (let index = 5; index >= 0; index -= 1) {
    text += (bytes[index] ?? 0).toString(16).toUpperCase().padStart(2, "0")
  }
  return text
}

export function parseDlt645Address(raw: string, defaults: PlcAddressDefaults): PlcAddress {
  const text = raw.trim()
  if (text === "") throw invalidAddress(raw, "地址为空")

  const separator = text.indexOf(";")
  let meterText = ""
  let rest = text
  if (separator >= 0) {
    const prefix = text.slice(0, separator)
    rest = text.slice(separator + 1)
    if (!prefix.startsWith("s=")) {
      throw invalidAddress(raw, "表号前缀必须是 s=<表号>;")
    }
    meterText = prefix.slice(2)
  }

  const fallbackMeter = defaults.station === undefined ? "999999999999" : String(defaults.station)
  const meterOf = (): string => normalizeDlt645Meter(meterText === "" ? fallbackMeter : meterText)

  if (CONTROL_TOKENS.has(rest.trim().toLowerCase())) {
    // 控制命令（跳闸 1CH / 合闸 1DH）没有数据标识：写 `ctl`，值 1=合、0=分。
    const controlOptions: Dlt645AddressOptions = {
      kind: "control",
      di: "00000000",
      meter: meterOf(),
      field: 0,
    }
    return createAddress(
      {
        protocol: "dlt645",
        raw,
        offset: 0,
        area: "control",
        zeroBased: true,
        options: controlOptions as unknown as Readonly<Record<string, string | number>>,
      },
      defaults,
    )
  }

  const dot = rest.indexOf(".")
  const diText = dot < 0 ? rest : rest.slice(0, dot)
  const fieldText = dot < 0 ? undefined : rest.slice(dot + 1)

  if (diText.length === 4 && DI_PATTERN.test(`${diText}0000`)) {
    // 1997 版只有 2 字节标识。宁可明确拒绝，也不要按 2007 版补 0 读出错误的值。
    throw unsupportedAddress(raw, "只支持 2007 版 4 字节数据标识（2 字节标识属 1997 版）")
  }
  if (!DI_PATTERN.test(diText)) {
    throw invalidAddress(raw, "数据标识必须是 8 位十六进制，例如 02010100")
  }
  const field = fieldText === undefined ? 0 : Number(fieldText)
  if (!Number.isInteger(field) || field < 0 || field > 255) {
    throw invalidAddress(raw, "字段序号必须是 0–255 的整数")
  }

  // 连接级 `meter-address` 由 URI 层填进 `defaults.station`（数字，12 位十进制在 2^53 内），
  // 左补 0 后即是表号原文；没配时用通配表号，让「先读地址再落库」也能跑。
  const fallback = defaults.station === undefined ? "999999999999" : String(defaults.station)
  const meter = normalizeDlt645Meter(meterText === "" ? fallback : meterText)

  const options: Dlt645AddressOptions = {
    kind: "data",
    di: diText.toUpperCase(),
    meter,
    field,
  }

  return createAddress(
    {
      protocol: "dlt645",
      raw,
      // `offset` 的语义在这里是「DI 的数值」，只用于稳定排序/比较，不参与报文。
      offset: Number.parseInt(options.di, 16),
      area: "data",
      zeroBased: true,
      options: options as unknown as Readonly<Record<string, string | number>>,
    },
    defaults,
  )
}

/** 从结构化地址里取回本协议自己的字段。 */
export function dlt645OptionsOf(address: PlcAddress): Dlt645AddressOptions {
  const options = address.options
  if (options === undefined || typeof options["di"] !== "string") {
    throw invalidAddress(address.raw, "地址缺少数据标识，请按 <DI8> 书写")
  }
  return {
    kind: options["kind"] === "control" ? "control" : "data",
    di: String(options["di"]),
    meter: String(options["meter"]),
    field: Number(options["field"] ?? 0),
  }
}

/** DI 是否含 `FFH`（数据块读）。 */
export function isDlt645Block(di: string): boolean {
  return di.slice(0, 2) === "FF" || di.slice(2, 4) === "FF" || di.slice(4, 6) === "FF" || di.slice(6, 8) === "FF"
}
