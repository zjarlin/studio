import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress, invalidAddress, unsupportedAddress } from "../../../shared/address.ts"

/**
 * CJ/T 188 的地址语法。
 *
 * ```
 * <DI4>[.<字段序号>]
 * s=<7 字节表号>;<DI4>[.<字段序号>]
 * ```
 *
 * 与 645 的两处差异是**协议事实**，不是笔误：
 * 1. 数据标识只有 2 字节（4 位十六进制），文本顺序**就是**线上顺序（`901F` 发 `90 1F`），
 *    不再做字节翻转；645 的 4 字节标识则是书写 `DI3..DI0`、线上反着传。
 * 2. 表号 7 字节 = 14 位十进制。
 *
 * `.字段序号` 用于 `901FH` 这种一帧多值的计量数据块：按点位类型宽度步进，
 * `901F.0` 是结算日累积流量、`901F.1` 是当前累积流量（缺省 `.1`）。
 */
export interface Cjt188AddressOptions {
  /** 4 位大写十六进制数据标识（线上顺序）。 */
  readonly di: string
  /** 14 位表号。 */
  readonly meter: string
  /** 数据块内字段序号。 */
  readonly field: number
}

const DI_PATTERN = /^[0-9A-Fa-f]{4}$/u
const METER_PATTERN = /^\d{1,14}$/u

export function normalizeCjt188Meter(text: string): string {
  const trimmed = text.trim()
  if (!METER_PATTERN.test(trimmed)) {
    throw invalidAddress(text, "表号必须是 1–14 位十进制数字")
  }
  return trimmed.padStart(14, "0")
}

/** 表号 → 7 字节 BCD，低字节在前（A0 是最低两位）。 */
export function cjt188MeterBytes(meter: string): Uint8Array {
  const digits = normalizeCjt188Meter(meter)
  const out = new Uint8Array(7)
  for (let index = 0; index < 7; index += 1) {
    const pair = digits.slice(14 - (index + 1) * 2, 14 - index * 2)
    out[index] = Number.parseInt(pair, 16)
  }
  return out
}

export function cjt188MeterText(bytes: Uint8Array): string {
  let text = ""
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    text += (bytes[index] ?? 0).toString(16).toUpperCase().padStart(2, "0")
  }
  return text
}

export function parseCjt188Address(raw: string, defaults: PlcAddressDefaults): PlcAddress {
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

  const dot = rest.indexOf(".")
  const diText = dot < 0 ? rest : rest.slice(0, dot)
  const fieldText = dot < 0 ? undefined : rest.slice(dot + 1)
  if (!DI_PATTERN.test(diText)) {
    throw unsupportedAddress(raw, "数据标识必须是 4 位十六进制，例如 901F")
  }
  const field = fieldText === undefined ? 0 : Number(fieldText)
  if (!Number.isInteger(field) || field !== 0) {
    // `901FH` 这类多值块的数据项切分要按 DD（数据长度/子标识）来，而 DD 的语义
    // 各家实现不一致（长度 / 子标识 / 首个数据字节都有）。没有真实抓包之前，
    // 宁可显式拒绝，也不要按猜测切出一段「看着合理」的水量。
    throw unsupportedAddress(raw, "多值数据块（如 901F 的字段切分）尚未支持，请按单值 DI 配置点位")
  }

  const fallback = defaults.station === undefined ? "00000000000000" : String(defaults.station)
  const options: Cjt188AddressOptions = {
    di: diText.toUpperCase(),
    meter: normalizeCjt188Meter(meterText === "" ? fallback : meterText),
    field,
  }

  return createAddress(
    {
      protocol: "cjt188",
      raw,
      offset: Number.parseInt(options.di, 16),
      area: "data",
      zeroBased: true,
      options: options as unknown as Readonly<Record<string, string | number>>,
    },
    defaults,
  )
}

export function cjt188OptionsOf(address: PlcAddress): Cjt188AddressOptions {
  const options = address.options
  if (options === undefined || typeof options["di"] !== "string") {
    throw invalidAddress(address.raw, "地址缺少数据标识，请按 <DI4> 书写")
  }
  return {
    di: String(options["di"]),
    meter: String(options["meter"]),
    field: Number(options["field"] ?? 1),
  }
}
