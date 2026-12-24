import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress, invalidAddress } from "../../../shared/address.ts"
import { mtsicsAddressSpecOf } from "../../../shared/mtsics.ts"

export function parseMtsicsAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "mtsics",
): PlcAddress {
  const text = raw.trim()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")
  const match = /^([A-Za-z][A-Za-z0-9_-]*)$/u.exec(text)
  if (match === null) throw invalidAddress(raw, "MT-SICS 地址应为 net / stable / tare / zero / tare-clear")
  const spec = mtsicsAddressSpecOf(match[1] ?? "")
  if (spec === undefined) {
    throw invalidAddress(raw, `不支持的 MT-SICS 点位：${match[1] ?? ""}`)
  }
  return createAddress(
    {
      protocol,
      raw,
      area: spec.name,
      offset: 0,
      zeroBased: true,
      options: {
        kind: spec.kind,
        readable: spec.readable ? 1 : 0,
        writable: spec.writable ? 1 : 0,
      },
    },
    { ...defaults, zeroBased: true },
  )
}

