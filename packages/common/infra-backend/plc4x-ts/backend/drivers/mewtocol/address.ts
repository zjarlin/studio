import { PlcError } from "../../../shared/errors.ts"
import { createAddress, invalidAddress } from "../../../shared/address.ts"
import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { mewtocolAreaSpecOf } from "../../../shared/mewtocol.ts"

/** 解析连接串里的站号，并保留与地址前缀相同的 `0..99` 约束。 */
export function parseMewtocolStation(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined
  const station = typeof value === "number" ? value : Number(String(value).trim())
  if (!Number.isInteger(station) || station < 1 || station > 99) {
    throw new PlcError({
      code: "INVALID_ADDRESS",
      message: `MEWTOCOL 站号必须是 1..99 的十进制整数：${String(value)}`,
      detail: { station: value },
    })
  }
  return station
}

export function isMewtocolBitArea(area: string): boolean {
  return mewtocolAreaSpecOf(area)?.bit === true
}

function splitStationPrefix(raw: string, defaults: PlcAddressDefaults): {
  readonly rest: string
  readonly station: number | undefined
} {
  let text = raw.trim()
  let station = defaults.station
  for (;;) {
    const match = /^([A-Za-z]+)\s*=\s*([^;]*);/u.exec(text)
    if (match === null) break
    const key = (match[1] ?? "").toLowerCase()
    if (key !== "s" && key !== "station") {
      throw invalidAddress(raw, `未知的地址前缀 ${key}=（只支持 s= / station=）`)
    }
    station = parseMewtocolStation(match[2])
    text = text.slice(match[0].length)
  }
  return { rest: text, station }
}

/**
 * 解析 MEWTOCOL-COM 地址；字区与接点区共用同一套「区名 + 十进制编号」语法。
 *
 * `DT`/`LD`/`FL` 是 ProtoForge 与手册模板使用的区名；`D`/`F` 是无歧义的历史短写。
 * 不把裸 `L` 归到 `LD`，因为 `L` 同时也是一个接点区，静默归一会把 `L10` 读错区。
 */
export function parseMewtocolAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "mewtocol",
): PlcAddress {
  const { rest, station } = splitStationPrefix(raw, defaults)
  if (rest.length === 0) throw invalidAddress(raw, "地址为空")
  const match = /^([A-Za-z]+)(\d+)$/u.exec(rest)
  if (match === null) {
    throw invalidAddress(raw, "MEWTOCOL 地址格式应为「区名 + 十进制编号」，例如 DT100 / LD5 / R0")
  }
  const spec = mewtocolAreaSpecOf(match[1] ?? "")
  if (spec === undefined) {
    throw invalidAddress(raw, `不支持的 MEWTOCOL 区：${match[1] ?? ""}`)
  }
  const digits = match[2] ?? ""
  const offset = Number(digits)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > spec.maxOffset) {
    throw invalidAddress(raw, `${spec.area} 编号必须在 0..${spec.maxOffset}：${digits}`)
  }
  return createAddress(
    {
      protocol,
      raw,
      area: spec.area,
      offset,
      zeroBased: true,
      ...(station === undefined ? {} : { station }),
      options: {
        protocolArea: spec.protocolArea,
        bit: spec.bit ? 1 : 0,
        writable: spec.writable ? 1 : 0,
      },
    },
    { ...defaults, zeroBased: true },
  )
}

