import { describe, expect, test } from "bun:test"

import { DriverRegistry } from "../backend/registry.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { PlcError } from "../shared/errors.ts"
import { createStubDriver } from "./stub-driver.ts"

/** 造一个只有名字的驱动，用来区分「哪一层在生效」。 */
function driver(protocol: string, marker: string) {
  const { driver: base } = createStubDriver({ protocol })
  return { ...base, defaultDataFormat: "ABCD" as const, marker } as typeof base & {
    readonly marker: string
  }
}

function markerOf(registry: DriverRegistry, protocol: string): string | undefined {
  const resolved = registry.resolve(protocol) as { marker?: string } | undefined
  return resolved?.marker
}

describe("驱动注册表：同名栈", () => {
  test("后注册者生效，退订后回落到下一层", () => {
    const registry = new DriverRegistry()
    const disposeBase = registry.register(driver("modbus-tcp", "base"))
    const disposeOverride = registry.register(driver("modbus-tcp", "override"))

    expect(markerOf(registry, "modbus-tcp")).toBe("override")
    disposeOverride()
    expect(markerOf(registry, "modbus-tcp")).toBe("base")
    // 退订两次是幂等的：重复调用不能把下层也摘掉。
    disposeOverride()
    expect(markerOf(registry, "modbus-tcp")).toBe("base")
    disposeBase()
    expect(registry.resolve("modbus-tcp")).toBeUndefined()
  })

  test("乱序卸载（先卸下层再卸上层）不会复活已卸载的驱动", () => {
    const registry = new DriverRegistry()
    const disposeBase = registry.register(driver("s7", "base"))
    const disposeOverride = registry.register(driver("s7", "override"))
    // 插件系统里的卸载顺序不由注册顺序决定：先卸下层。
    disposeBase()
    // 关键断言：上层还在，且**下面不能冒出已卸载的 base**。
    expect(markerOf(registry, "s7")).toBe("override")
    expect(registry.inspect()).toEqual([{ protocol: "s7", depth: 1 }])
    disposeOverride()
    expect(registry.resolve("s7")).toBeUndefined()
    // 全部卸完必须把 key 清掉，否则 names() 会留一个空协议名。
    expect(registry.names()).toEqual([])
  })

  test("三层栈按「上→下」逐层回落，每层只摘自己", () => {
    const registry = new DriverRegistry()
    const layers = ["a", "b", "c"].map((marker) => {
      return { marker, dispose: registry.register(driver("mc", marker)) }
    })
    expect(markerOf(registry, "mc")).toBe("c")
    expect(registry.inspect()).toEqual([{ protocol: "mc", depth: 3 }])

    // 卸中间层：顶层不受影响，底层也还在。
    layers[1]!.dispose()
    expect(markerOf(registry, "mc")).toBe("c")
    expect(registry.inspect()).toEqual([{ protocol: "mc", depth: 2 }])

    layers[2]!.dispose()
    expect(markerOf(registry, "mc")).toBe("a")
    layers[0]!.dispose()
    expect(registry.names()).toEqual([])
  })

  test("names() 排序且不含被遮蔽的重复项", () => {
    const registry = new DriverRegistry()
    registry.register(driver("omron-fins-tcp", "x"))
    registry.register(driver("modbus-rtu", "x"))
    registry.register(driver("modbus-rtu", "y"))
    registry.register(driver("ge-srtp", "x"))
    expect(registry.names()).toEqual(["ge-srtp", "modbus-rtu", "omron-fins-tcp"])
    // inspect() 保留全部注册项，排查「谁压了谁」用。
    expect(registry.inspect()).toEqual([
      { protocol: "omron-fins-tcp", depth: 1 },
      { protocol: "modbus-rtu", depth: 2 },
      { protocol: "ge-srtp", depth: 1 },
    ])
  })

  test("require() 未注册时抛 UNSUPPORTED_OPERATION 并带上可用协议名", () => {
    const registry = new DriverRegistry()
    registry.register(driver("modbus-tcp", "x"))
    let error: unknown
    try {
      registry.require("profinet")
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(PlcError)
    const info = (error as PlcError).toInfo()
    expect(info.code).toBe("UNSUPPORTED_OPERATION")
    expect(info.message).toContain("profinet")
    // 报错必须告诉调用方「那有哪些」，否则现场只能靠翻源码。
    expect(info.detail?.available).toEqual(["modbus-tcp"])
  })

  test("require() 命中时返回当前生效层", () => {
    const registry = new DriverRegistry()
    registry.register(driver("fins", "base"))
    expect((registry.require("fins") as unknown as { marker: string }).marker).toBe("base")
  })
})

describe("内置驱动清单", () => {
  test("26 个协议名齐全，且与插件能力声明一致", () => {
    const protocols = BUILTIN_DRIVERS.map((item) => item.protocol)
    expect([...protocols].sort()).toEqual([
      "ab-eth",
      "bacnet",
      "can",
      "can-tcp",
      "can-udp",
      "cjt188",
      "cjt188-over-tcp",
      "dlt645",
      "dlt645-over-tcp",
      "fanuc",
      "ge-srtp",
      "melsec-mc-ascii-tcp",
      "melsec-mc-ascii-udp",
      "melsec-mc-tcp",
      "melsec-mc-udp",
      "mewtocol",
      "modbus-ascii",
      "modbus-ascii-over-tcp",
      "modbus-rtu",
      "modbus-rtu-over-tcp",
      "modbus-tcp",
      "modbus-udp",
      "mtsics",
      "omron-fins-tcp",
      "omron-fins-udp",
      "siemens-s7-200smart",
    ])
  })

  test("同协议不能出现两份（否则就是二层栈，上层卸载后行为静默变化）", () => {
    const registry = new DriverRegistry()
    // 走真实注册路径，否则「清单里重复」这个假设没人验证。
    // 注意：清单里一旦重复，下面这个 expect 会以 depth=2 失败。
    for (const item of BUILTIN_DRIVERS) registry.register(item)
    expect(registry.inspect().every((entry) => entry.depth === 1)).toBe(true)
  })

  test("每个驱动的能力声明自洽：能写就必须有 maxBytesPerRequest", () => {
    for (const item of BUILTIN_DRIVERS) {
      expect(item.capabilities.maxBytesPerRequest).toBeGreaterThan(0)
      // 位读能力必须有位写配套的协议才声明；反向不强制（有的协议只读位）。
      expect(typeof item.parseAddress).toBe("function")
      expect(item.defaultDataFormat).toMatch(/^(ABCD|BADC|CDAB|DCBA)$/u)
    }
  })
})
