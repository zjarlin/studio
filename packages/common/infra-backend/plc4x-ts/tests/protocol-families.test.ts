import { describe, expect, test } from "bun:test"

import {
  PLC_PROTOCOL_FAMILIES,
  groupByProtocolFamily,
  isPlcProtocolFamily,
  protocolFamilyOf,
  protocolVariantOf,
} from "../shared/protocol-families.ts"
import { PLC_PROTOCOLS } from "../shared/protocols.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"

/**
 * 协议族表的闭合判据。
 *
 * 这一层守的是「界面上按族分组时一个协议都不能丢」：族表少一个协议，
 * 症状不是报错，而是这个协议在级联选择器里**根本不存在** —— 现场只能改代码。
 * 因此这里钉三件事：不留漏、不留多、不留重。
 */
const memberProtocols = PLC_PROTOCOL_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => variant.protocol),
)

describe("协议族表与协议清单闭合", () => {
  test("每个内置协议恰好登记一次（不重不漏）", () => {
    expect([...memberProtocols].sort()).toEqual([...PLC_PROTOCOLS].sort())
    expect(new Set(memberProtocols).size).toBe(memberProtocols.length)
  })

  test("族 id 不重复，且每个族至少一个成员", () => {
    const ids = PLC_PROTOCOL_FAMILIES.map((family) => family.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const family of PLC_PROTOCOL_FAMILIES) {
      expect(family.variants.length).toBeGreaterThan(0)
      expect(family.label.trim().length).toBeGreaterThan(0)
      for (const variant of family.variants) {
        // 第二列是给人看的档位名：空串会让级联器渲染出一行点不中的空白。
        expect(variant.series.trim().length).toBeGreaterThan(0)
      }
    }
  })
})

describe("任意写法都能落回族与系列", () => {
  test("别名、前缀、大小写都收敛（归一只有 normalizeProtocolName 一份）", () => {
    expect(protocolFamilyOf("plc4x:s7")?.id).toBe("siemens")
    expect(protocolFamilyOf("S7-200SMART")?.id).toBe("siemens")
    expect(protocolFamilyOf("melsec")?.id).toBe("melsec")
    expect(protocolVariantOf("s7")?.series).toBe("S7-200 SMART / 1200 / 1500 / 300 / 400")
    expect(protocolVariantOf("plc4x:siemens-s7")?.series).toBe("S7-200 SMART / 1200 / 1500 / 300 / 400")
  })

  test("未登记协议不给假族（MQTT / OPC UA 由调用方收进「其他」）", () => {
    expect(protocolFamilyOf("mqtt")).toBeUndefined()
    expect(protocolFamilyOf("opcua")).toBeUndefined()
    expect(isPlcProtocolFamily("modbus")).toBe(true)
    expect(isPlcProtocolFamily("mqtt")).toBe(false)
  })
})

describe("groupByProtocolFamily", () => {
  const items = PLC_PROTOCOLS.map((protocol) => ({ protocol, label: protocol }))

  test("族顺序、成员顺序都与族表一致，空族不输出", () => {
    const groups = groupByProtocolFamily(items, (item) => item)
    expect(groups.map((group) => group.id)).toEqual(
      PLC_PROTOCOL_FAMILIES.map((family) => family.id).filter((id) =>
        PLC_PROTOCOL_FAMILIES.some(
          (family) => family.id === id && family.variants.some((variant) =>
            (PLC_PROTOCOLS as readonly string[]).includes(variant.protocol),
          ),
        ),
      ),
    )
    const modbus = groups.find((group) => group.id === "modbus")
    expect(modbus?.leaves.map((leaf) => leaf.item.protocol)).toEqual([
      "modbus-tcp",
      "modbus-udp",
      "modbus-rtu",
      "modbus-rtu-over-tcp",
      "modbus-ascii",
      "modbus-ascii-over-tcp",
    ])
  })

  test("族内顺序跟族表走，不跟调用方给的顺序（目录按 code 排序会把 TCP 排到最后）", () => {
    // 驱动目录是 `code.localeCompare` 排的：ASCII 在 TCP 前、MC ASCII 在 binary 前。
    // 照搬过去界面上第一条永远是 ASCII，现场最常用的 TCP 落到最后 —— 族表本身就是
    // 「先列谁」的答案，分组时按它重排一次。
    const reversed = [...items].reverse()
    const groups = groupByProtocolFamily(reversed, (item) => item)
    expect(
      groups.find((group) => group.id === "modbus")?.leaves.map((leaf) => leaf.series),
    ).toEqual(["TCP", "UDP", "RTU", "RTU over TCP", "ASCII", "ASCII over TCP"])
    expect(
      groups.find((group) => group.id === "melsec")?.leaves.map((leaf) => leaf.series),
    ).toEqual(["3E binary · TCP", "3E binary · UDP", "3E ASCII · TCP", "3E ASCII · UDP"])
    // 稳定排序的边界：同协议的两个实现保持调用方给的先后（不代表哪个「更新」）。
    // 合并 S7 后同一族只剩一个协议，这里用 Modbus 的两个实现守同一条规则。
    const sameProtocol = groupByProtocolFamily(
      [
        { protocol: "modbus-rtu", label: "实现甲" },
        { protocol: "modbus-tcp", label: "实现乙" },
      ],
      (item) => item,
    )
    expect(sameProtocol[0]?.leaves.map((leaf) => leaf.item.label)).toEqual(["实现乙", "实现甲"])
  })

  test("未登记协议收进末组，第二列用调用方给的 label", () => {
    const groups = groupByProtocolFamily(
      [...items, { protocol: "mqtt", label: "MQTT" }, { protocol: "opcua", label: "OPC UA" }],
      (item) => item,
    )
    const last = groups.at(-1)
    expect(last?.id).toBe("other")
    expect(last?.leaves.map((leaf) => leaf.series)).toEqual(["MQTT", "OPC UA"])
    // 自定义文案：调用方按自己的协议词汇表起名，而不是被库里的中文钉死。
    const renamed = groupByProtocolFamily(
      [{ protocol: "mqtt", label: "MQTT" }],
      (item) => item,
      { otherLabel: "Third-party" },
    )
    expect(renamed[0]?.label).toBe("Third-party")
  })

  test("不按协议名去重（同协议两个实现都要能选到）", () => {
    const groups = groupByProtocolFamily(
      [
        { protocol: "siemens-s7-200smart", label: "旧实现" },
        { protocol: "siemens-s7-200smart", label: "新实现" },
      ],
      (item) => item,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]?.leaves).toHaveLength(2)
    expect(groups[0]?.leaves.map((leaf) => leaf.series)).toEqual([
      "S7-200 SMART / 1200 / 1500 / 300 / 400",
      "S7-200 SMART / 1200 / 1500 / 300 / 400",
    ])
  })

  test("内置驱动全部能落到族里（不会出现「装了驱动、界面上找不到」）", () => {
    const groups = groupByProtocolFamily(BUILTIN_DRIVERS, (driver) => ({
      protocol: driver.protocol,
      label: driver.protocol,
    }))
    expect(groups.some((group) => group.id === "other")).toBe(false)
    expect(groups.flatMap((group) => group.leaves)).toHaveLength(BUILTIN_DRIVERS.length)
  })
})
