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

  test("S7：机架/槽位/机型可填（合并后只剩 siemens-s7-200smart 一个目录项）", () => {
    const driver = byDriverId("plc4x:siemens-s7-200smart")
    const names = driver?.options.map((item) => item.name) ?? []
    expect(names).toContain("rack")
    expect(names).toContain("slot")
    expect(names).toContain("model")
    expect(driver?.options.find((item) => item.name === "slot")?.defaultValue).toBe("2")
    // 缺省机型是 S200Smart；S1200/1500 由这一项选，不再有第二个协议。
    const model = driver?.options.find((item) => item.name === "model")
    expect(model?.defaultValue).toBe("S200Smart")
    expect(model?.enums).toEqual(["S1200", "S300", "S400", "S1500", "S200Smart", "S200"])
    // 旧目录项不再存在：否则级联器与运行时列表又会各显示一条。
    expect(byDriverId("plc4x:s7")).toBeUndefined()
    expect(byDriverId("plc4x:siemens-s7")).toBeUndefined()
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

  test("连接级通用参数（零基 / 字节序）对地址语义可配的驱动可见", () => {
    // `s7` 不在这张表里：它的地址恒为零基字节地址、线上恒大端，两项都改不动（见下一条）。
    for (const driverId of ["plc4x:modbus-tcp", "plc4x:ge-srtp"]) {
      const names = byDriverId(driverId)?.options.map((item) => item.name) ?? []
      expect(names).toContain("zero-based")
      expect(names).toContain("byte-order")
    }
  })

  test("S7 不给「地址零基 / 字节序」：两个值由协议钉死，露出下拉等于「填了不生效」", () => {
    /**
     * 判据不能只写「目录里没有这两个名字」（改个排除清单就能骗过），要写成
     * 「界面上不出现」+「底层确实是恒定值」两条同时成立：
     * - `parseSiemensAddress()` 恒按零基解析，`zeroBased` 永远是 true；
     * - 驱动默认字节序恒为 `ABCD`（S7 线上大端，字不交换）。
     * 只要有一条能变，这个排除就该撤掉。
     */
    const names = byDriverId("plc4x:siemens-s7-200smart")?.options.map((item) => item.name) ?? []
    expect(names).not.toContain("zero-based")
    expect(names).not.toContain("byte-order")

    // 声明（界面读的那份）已经剔除了两项；驱动本体仍然按恒定值工作。
    expect(declarations.get("siemens-s7-200smart")?.connectionParameterExclusions).toEqual([
      "zero-based",
      "byte-order",
    ])
    const s7 = BUILTIN_DRIVERS.find((driver) => driver.protocol === "siemens-s7-200smart")
    expect(s7?.defaultDataFormat).toBe("ABCD")
    // 传 `zeroBased: false` / `dataFormat: "CDAB"` 也照旧按零基 + ABCD 解析：
    // S7 没有「手册一基」这回事，字节序也不能改 —— 这正是不能给下拉的理由。
    const address = s7?.parseAddress("DB1.DBW0", { zeroBased: false, dataFormat: "CDAB" })
    expect(address?.zeroBased).toBe(true)
  })

  test("字节序的默认值随驱动下发：留空时生效的就是这条驱动的默认字节序", () => {
    /**
     * 通用声明 `CONNECTION_PARAMETERS` 里的 `byte-order` 没有 `default`（合法的默认值
     * 因协议而异：Modbus CDAB、S7 ABCD、GE DCBA）。表单留空时生效的是驱动默认值，
     * 而空下拉 +「请选择」会让人以为必须选一次。目录必须把**该驱动的**默认值下发，
     * 判据就是「占位提示 === 驱动的 defaultDataFormat」，不是写死某个字符串。
     */
    // S7 不在这张表里：它把 `byte-order` 整项排除了（上一节），不该有占位提示。
    for (const [driverId, protocol] of [
      ["plc4x:modbus-tcp", "modbus-tcp"],
      ["plc4x:modbus-rtu", "modbus-rtu"],
      ["plc4x:ge-srtp", "ge-srtp"],
    ] as const) {
      const expected = declarations.get(protocol)?.defaultDataFormat
      expect(expected).toBeDefined()
      const option = byDriverId(driverId)?.options.find((item) => item.name === "byte-order")
      expect(option?.defaultValue).toBe(expected)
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

describe("连接参数的分块与进制来自声明出处", () => {
  test("分块就是声明出处：协议自带 → protocol，传输 → transport，通用 → common", () => {
    /**
     * 页面靠这个标签把参数摆到「协议参数 / 传输参数 / 通用参数」三块里，
     * 不再持有「谁显示在哪」的排除清单。早先那两张清单（`runtimeOptions` /
     * `serialDefaults`）每加一块专属面板都要回来改，漏改的症状是同一个参数
     * 在两张表单里各有一个控件、改一处另一处不生效。
     *
     * 判据写成「块 ∌ 别的块」，因为漂移的表现永远是同一条参数同时落进两块。
     */
    const groups: Record<string, string[]> = {}
    for (const driver of drivers) {
      for (const option of driver.options) {
        // `scope` 在契约里是可选的（老目录项默认 `protocol`）；这里要钉的是
        // 「给了就必须是三块之一」，缺省由页面按 `protocol` 处理。
        expect(["protocol", "transport", "common"]).toContain(option.scope ?? "protocol")
        const key = `${driver.driverId}:${option.name}`
        groups[key] = [...(groups[key] ?? []), option.scope as string]
      }
    }
    const duplicated = Object.entries(groups).filter(([, scopes]) => new Set(scopes).size > 1)
    expect(duplicated).toEqual([])
  })

  test("协议参数：unit-id / rack / pc-no 都在 protocol 块里", () => {
    const scopeOf = (driverId: string, name: string) =>
      byDriverId(driverId)?.options.find((item) => item.name === name)?.scope
    expect(scopeOf("plc4x:modbus-tcp", "unit-id")).toBe("protocol")
    expect(scopeOf("plc4x:siemens-s7-200smart", "rack")).toBe("protocol")
    expect(scopeOf("plc4x:melsec-mc-tcp", "pc-no")).toBe("protocol")
    expect(scopeOf("plc4x:omron-fins-tcp", "client-node")).toBe("protocol")
  })

  test("通用项与传输项不混进协议块", () => {
    const scopeOf = (driverId: string, name: string) =>
      byDriverId(driverId)?.options.find((item) => item.name === name)?.scope
    expect(scopeOf("plc4x:modbus-tcp", "zero-based")).toBe("common")
    expect(scopeOf("plc4x:modbus-tcp", "byte-order")).toBe("common")
    expect(scopeOf("plc4x:modbus-rtu", "baud-rate")).toBe("transport")
    expect(scopeOf("plc4x:siemens-s7-200smart", "connect-timeout-ms")).toBe("transport")
  })

  test("十六进制参数带 base: 16 —— 页面按它显示，否则 0xff 会显示成 255 并存成 597", () => {
    /**
     * 库的 `coerceParameter()` 对 `kind: "hex"` 走 `parseInt(text, 16)`。
     * 契约若不搬 `base`，页面会按十进制渲染 `0xff` 的默认值 255，
     * 而驱动收到的是 `parseInt("255", 16) === 597` —— 界面上写着 255，实际发出 597。
     */
    for (const name of ["pc-no", "module-io", "monitor-timer"]) {
      const option = byDriverId("plc4x:melsec-mc-tcp")?.options.find((item) => item.name === name)
      expect(option?.base).toBe(16)
    }
    // 十进制参数不许多带 base：否则页面会按十六进制渲染 `slot=2` 这类普通整数。
    expect(byDriverId("plc4x:siemens-s7-200smart")?.options.find((item) => item.name === "slot")?.base).toBeUndefined()
    expect(byDriverId("plc4x:modbus-tcp")?.options.find((item) => item.name === "unit-id")?.base).toBeUndefined()
  })

  test("接线参数带 link：只有波特率/数据位/停止位/校验位，超时与重连不带", () => {
    /**
     * 界面按 `link` 把串口设备名与这四项放进同一格「串口链路」，超时与重连留在
     * 「传输参数」—— 与 TCP 连接同一位置。判据若退化成 `transport === "serial"`，
     * 串口连接会把建链超时挪进「串口链路」，于是同一个参数在两种连接里位于两个分组。
     */
    const link = (driverId: string, name: string) =>
      byDriverId(driverId)?.options.find((item) => item.name === name)?.link
    for (const name of ["baud-rate", "data-bits", "stop-bits", "parity"]) {
      expect(link("plc4x:modbus-rtu", name)).toBe(true)
    }
    for (const name of ["connect-timeout-ms", "request-timeout-ms", "reconnect"]) {
      expect(link("plc4x:modbus-rtu", name)).toBeUndefined()
    }
    // TCP 上没有任何一格标 link（它没有「这条线怎么接」这件事）。
    const tcpLinks = byDriverId("plc4x:modbus-tcp")?.options.filter((item) => item.link === true) ?? []
    expect(tcpLinks).toHaveLength(0)
  })

  test("Modbus 串行帧的数据位在契约里就收窄（RTU 只有 8，ASCII 有 7/8）", () => {
    /**
     * 「Modbus 串行帧能用哪几档」是帧格式知识，由库回答；页面只渲染契约给的 `enums`。
     * 早先页面自己按协议名过滤一遍（`data-bits` 只留 7/8），库改了页面不会跟。
     */
    const dataBits = (driverId: string) =>
      byDriverId(driverId)?.options.find((item) => item.name === "data-bits")?.enums
    expect(dataBits("plc4x:modbus-rtu")).toEqual(["8"])
    expect(dataBits("plc4x:modbus-ascii")).toEqual(["7", "8"])
  })
})
