import { describe, expect, test } from "bun:test"

import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { convertPlc4xAddress } from "../shared/plc4x-address.ts"
import { PLC_PROTOCOLS } from "../shared/protocols.ts"
import { protocolFamilyOf } from "../shared/protocol-families.ts"
import { normalizeProtocolName, parsePlcUri } from "../shared/uri.ts"

const PROTOFORGE_PROTOCOLS = [
  {
    protocol: "mewtocol",
    alias: "panasonic",
    uri: "panasonic://127.0.0.1:2049?station=1",
    family: "mewtocol",
    address: "DT100:FLOAT32",
    type: "float",
  },
  {
    protocol: "bacnet",
    alias: "bacnet-ip",
    uri: "bacnet-ip://127.0.0.1:47808",
    family: "bacnet",
    address: "analog-input:1/present-value",
    type: "float",
  },
  {
    protocol: "mtsics",
    alias: "toledo",
    uri: "toledo://127.0.0.1:1701",
    family: "mtsics",
    address: "net:FLOAT32",
    type: "float",
  },
  {
    protocol: "ab-eth",
    alias: "eip",
    uri: "eip://127.0.0.1:44818",
    family: "ab",
    address: "Tag1:FLOAT32",
    type: "float",
  },
  {
    protocol: "fanuc",
    alias: "focas",
    uri: "focas://127.0.0.1:8193",
    family: "fanuc",
    address: "absolute.0:INT32",
    type: "int32",
  },
] as const

describe("ProtoForge 补齐协议的统一契约", () => {
  test("协议清单、驱动注册表、族表与别名同时闭合", () => {
    for (const item of PROTOFORGE_PROTOCOLS) {
      expect(PLC_PROTOCOLS).toContain(item.protocol)
      expect(BUILTIN_DRIVERS.some((driver) => driver.protocol === item.protocol)).toBe(true)
      expect(normalizeProtocolName(item.alias)).toBe(item.protocol)
      expect(protocolFamilyOf(item.alias)?.id).toBe(item.family)
    }
  })

  test("别名 URI 归一后仍按同一驱动解析，地址换算都返回统一类型", () => {
    for (const item of PROTOFORGE_PROTOCOLS) {
      const canonical = normalizeProtocolName(item.alias)
      const driver = BUILTIN_DRIVERS.find((entry) => entry.protocol === canonical)
      if (driver === undefined) throw new Error(`缺少驱动 ${canonical}`)
      const parsed = parsePlcUri(item.uri, driver)
      expect(parsed.protocol).toBe(item.protocol)
      expect(parsed.host).toBe("127.0.0.1")
      expect(convertPlc4xAddress(item.address, item.alias).dataType).toBe(item.type)
    }
  })
})

