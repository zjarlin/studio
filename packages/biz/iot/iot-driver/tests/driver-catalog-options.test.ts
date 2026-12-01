import { describe, expect, test } from "bun:test"

import { BUILTIN_DRIVERS, describeDriverRegistry } from "@zjarlin/plc4x-ts"
import { parsePlcUri } from "@zjarlin/plc4x-ts/shared"

import { allDrivers, driversOf } from "../backend/catalog/driver-catalog.ts"
import type { DriverDescriptor } from "../shared/index.ts"

/**
 * 界面上的连接参数表单必须由库里驱动声明生成。
 *
 * 判据是「页面上能填的每个键，库都认得」：多一个就是填了不生效，
 * 少一个就是现场配不了。这一层最容易发生的漂移是「库加了参数、页面没加」
 * 与「页面还留着已删掉的参数」。
 */

const drivers = allDrivers()
const byDriverId = (driverId: string) =>
  drivers.find((item) => item.driverId === driverId)

/** 库声明（`plc4x-ts` 的驱动表），与目录同源：`describeDriverRegistry` 也是目录用的那一份。 */
const declarations = new Map(describeDriverRegistry(BUILTIN_DRIVERS).map((item) => [item.protocol, item]))

/**
 * 目录项 → 库声明。只有 `plc4x:*` 那批有声明（判据见 `tests/catalog-uri-closure.test.ts`）：
 * `opcua` / `mqtt` 由各自的协议包接入，`fins` / `mtsics` 是 Kotlin 遗留。
 */
function declarationOf(driver: DriverDescriptor) {
  if (!driver.driverId.startsWith("plc4x:")) return undefined
  const direct = declarations.get(driver.driverId.slice("plc4x:".length))
  if (direct !== undefined) return direct
  const example = driver.connectionExample
  if (example === undefined) return undefined
  const protocol = example.includes("://") ? example.slice(0, example.indexOf("://")).replace(/^\w+:/u, "") : ""
  return declarations.get(protocol)
}

/**
 * 造一条只带**一个**参数的 URI：与页面「只改这一个字段」时按下保存的形状一致。
 *
 * 只带一个键是刻意的：多键会把「A 的枚举值非法」与「B 的默认值缺失」混在一条
 * 报错里，而这里要钉的是「下拉里每一个选项都能被解析」。
 */
function uriWith(driver: DriverDescriptor, option: DriverDescriptor['options'][number], value: string): string {
  const base = driver.connectionExample ?? `${driver.driverId}://127.0.0.1:1`
  const [head = base] = base.split("?")
  return `${head}?${encodeURIComponent(option.name)}=${encodeURIComponent(value)}`
}

describe("驱动目录的连接参数来自 plc4x-ts 声明", () => {
  test("Modbus TCP：unit-id 可填，且带默认值", () => {
    const driver = byDriverId("plc4x:modbus-tcp")
    expect(driver?.options.map((item) => item.name)).toContain("unit-id")
    expect(driver?.options.find((item) => item.name === "unit-id")?.defaultValue).toBe("1")
  })

  test("S7：机架/槽位可填（Kotlin 目录叫 s7，库里叫 siemens-s7）", () => {
    const driver = byDriverId("plc4x:s7")
    const names = driver?.options.map((item) => item.name) ?? []
    expect(names).toContain("rack")
    expect(names).toContain("slot")
    expect(driver?.options.find((item) => item.name === "slot")?.defaultValue).toBe("2")
  })

  test("三菱：3E 帧头的四项都出现在表单里", () => {
    const names = byDriverId("plc4x:melsec-mc-tcp")?.options.map((item) => item.name) ?? []
    for (const name of ["network-no", "pc-no", "module-io", "monitor-timer", "station"]) {
      expect(names).toContain(name)
    }
  })

  test("FINS：节点号三项", () => {
    const names = byDriverId("plc4x:omron-fins-tcp")?.options.map((item) => item.name) ?? []
    for (const name of ["station", "client-node", "unit-number", "network-no"]) {
      expect(names).toContain(name)
    }
  })

  test("串口变体才有串口参数；TCP 变体不显示波特率", () => {
    const serialNames = byDriverId("plc4x:modbus-rtu")?.options.map((item) => item.name) ?? []
    expect(serialNames).toContain("baud-rate")
    const tcpNames = byDriverId("plc4x:modbus-tcp")?.options.map((item) => item.name) ?? []
    expect(tcpNames).not.toContain("baud-rate")
  })

  test("连接级通用参数（零基 / 字节序）对所有驱动可见", () => {
    for (const driverId of ["plc4x:modbus-tcp", "plc4x:s7", "plc4x:ge-srtp"]) {
      const names = byDriverId(driverId)?.options.map((item) => item.name) ?? []
      expect(names).toContain("zero-based")
      expect(names).toContain("byte-order")
    }
  })

  test("枚举参数的取值域随契约下发（页面据此渲染下拉，不再自己抄表）", () => {
    /**
     * 判据是「有限取值集合必须带 `enums`」：页面只按 `enums` 决定控件类型，
     * 缺了它就会渲染自由文本框 —— 现场把 `CDAB` 打成 `CDBA` 要到建链后才报错。
     *
     * 这几条各自对应一个真实缺陷：`byte-order` 早年渲染成文本框（库的
     * `PlcParameterSpec` 没给 `values`）；`security-policy` / `security-mode` /
     * `protocol-version` / `qos` 的取值域写在页面里，与目录声明分居两处。
     */
    const expected: Record<string, readonly string[]> = {
      "plc4x:modbus-tcp": ["byte-order"],
    }
    for (const [driverId, names] of Object.entries(expected)) {
      for (const name of names) {
        const option = byDriverId(driverId)?.options.find((item) => item.name === name)
        expect(option?.enums).toEqual(["ABCD", "BADC", "CDAB", "DCBA"])
      }
    }
    expect(byDriverId("opcua")?.options.find((item) => item.name === "security-policy")?.enums).toContain(
      "Basic256Sha256",
    )
    expect(byDriverId("opcua")?.options.find((item) => item.name === "security-mode")?.enums).toEqual([
      "None",
      "Sign",
      "SignAndEncrypt",
    ])
    expect(byDriverId("mqtt")?.options.find((item) => item.name === "protocol-version")?.enums).toEqual([
      "3.1.1",
      "5.0",
    ])
    expect(byDriverId("mqtt")?.options.find((item) => item.name === "qos")?.enums).toEqual(["0", "1", "2"])
  })

  test("枚举参数的取值域都能被 parsePlcUri 接受（下拉里不出现填了就报错的值）", () => {
    const problems: string[] = []
    for (const driver of driversOf()) {
      const declaration = declarationOf(driver)
      if (declaration === undefined) continue
      for (const option of driver.options) {
        if (option.enums === undefined) continue
        for (const value of option.enums) {
          try {
            parsePlcUri(uriWith(driver, option, value), declaration)
          } catch (error) {
            problems.push(`${driver.driverId}.${option.name}=${value}：${(error as Error).message}`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })

  test("没实现的协议不给参数（不给出「能填但不生效」的表单）", () => {
    const driver = byDriverId("plc4x:ab-eth")
    expect(driver?.options).toEqual([])
  })
})
