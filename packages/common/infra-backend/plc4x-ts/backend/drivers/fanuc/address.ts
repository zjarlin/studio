import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress } from "../../../shared/address.ts"
import { parseFanucAddressParts } from "../../../shared/fanuc.ts"

export function parseFanucAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "fanuc",
): PlcAddress {
  const parts = parseFanucAddressParts(raw)
  return createAddress(
    {
      protocol,
      raw,
      area: parts.field.name,
      offset: parts.axis ?? 0,
      zeroBased: true,
      options: {
        field: parts.field.name,
        ...(parts.axis === undefined ? {} : { axis: parts.axis }),
      },
    },
    { ...defaults, zeroBased: true },
  )
}

