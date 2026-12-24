import type { PlcAddress, PlcAddressDefaults } from "../../../shared/address.ts"
import { createAddress } from "../../../shared/address.ts"
import { parseBacnetAddressParts } from "../../../shared/bacnet.ts"

export function parseBacnetAddress(
  raw: string,
  defaults: PlcAddressDefaults = {},
  protocol = "bacnet",
): PlcAddress {
  const parts = parseBacnetAddressParts(raw)
  return createAddress(
    {
      protocol,
      raw,
      area: parts.objectType.name,
      offset: parts.instance,
      zeroBased: true,
      options: {
        objectType: parts.objectType.id,
        propertyId: parts.property.id,
        writable: parts.objectType.writable ? 1 : 0,
      },
    },
    defaults,
  )
}

