import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress } from "../../../shared/address.ts"
import { parseAbTagText } from "../../../shared/ab.ts"

export interface AbAddressInfo {
  readonly tag: string
  readonly cipType: number | undefined
}

/** 把 `Tag1:FLOAT32` 这类可读类型后缀拆出去；不带后缀时保留原 tag 名。 */
export function parseAbAddressInfo(raw: string): AbAddressInfo {
  const parsed = parseAbTagText(raw)
  return parsed.type === undefined
    ? { tag: parsed.tag, cipType: undefined }
    : { tag: parsed.tag, cipType: parsed.type.code }
}

export function parseAbAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "ab-eth",
): PlcAddress {
  const info = parseAbAddressInfo(raw)
  return createAddress(
    {
      protocol,
      raw,
      offset: 0,
      zeroBased: true,
      options: {
        tag: info.tag,
        ...(info.cipType === undefined ? {} : { cipType: info.cipType }),
      },
    },
    { ...defaults, zeroBased: true },
  )
}

