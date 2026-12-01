import { describe, expect, test } from "bun:test"

import {
  MODBUS_FRAMINGS,
  MODBUS_MBAP_STATION_RANGE,
  MODBUS_PROTOCOL_FRAMINGS,
  MODBUS_SERIAL_STATION_RANGE,
  isModbusProtocol,
  modbusFramingOf,
  modbusStationRange,
  modbusStationRangeOf,
} from "../shared/modbus.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"
import { parsePlcUri } from "../shared/uri.ts"

/**
 * 站号区间的**唯一**判据。
 *
 * 这三行断言对应三个真实缺陷（都不是理论风险）：
 *
 * 1. `modbus-udp` 的帧格式是 MBAP（单元号一整字节），但页面按 `endsWith('modbus-tcp')`
 *    判传输，把它当串口限成 1..247 —— 现场 UDP 网关后端设备的 248 号从站配不出来；
 * 2. `modbus-rtu-over-tcp` / `modbus-ascii-over-tcp` 走 TCP 但用串行帧，
 *    被同一句 `endsWith` 判成 MBAP，放行到 255 —— 那一段是保留地址，配了只会超时；
 * 3. 连接表单与点位编辑器各自写死一份上界，两处同时存在且没有人知道谁权威。
 *
 * 判据写成「协议名 → 帧格式 → 区间」的纯函数，浏览器侧的三个表单调同一个函数。
 */

describe("协议名 → 帧格式", () => {
  test("六条内置驱动全部有帧格式，一个不缺", () => {
    // 缺一条的症状不是报错：`modbusStationRange()` 返回 undefined，
    // 页面回落到「不拦」，非法值就一路存进数据库。
    const builtinModbus = BUILTIN_DRIVERS.map((driver) => driver.protocol).filter((protocol) =>
      protocol.startsWith("modbus-"),
    )
    expect(builtinModbus.length).toBe(6)
    for (const protocol of builtinModbus) {
      expect(modbusFramingOf(protocol)).not.toBe(undefined)
    }
  })

  test("over-tcp 变体是串行帧，不是 MBAP（名字里的 `-tcp` 只说明传输）", () => {
    expect(modbusFramingOf("modbus-tcp")).toBe("mbap")
    expect(modbusFramingOf("modbus-udp")).toBe("mbap")
    expect(modbusFramingOf("modbus-rtu")).toBe("rtu")
    expect(modbusFramingOf("modbus-rtu-over-tcp")).toBe("rtu")
    expect(modbusFramingOf("modbus-ascii")).toBe("ascii")
    expect(modbusFramingOf("modbus-ascii-over-tcp")).toBe("ascii")
  })

  test("表里的帧格式都在词表内（没有手写字符串漂移）", () => {
    for (const framing of Object.values(MODBUS_PROTOCOL_FRAMINGS)) {
      expect(MODBUS_FRAMINGS).toContain(framing)
    }
  })

  test("非 Modbus 协议一律返回 undefined（不猜帧格式）", () => {
    for (const protocol of ["siemens-s7", "melsec-mc-tcp", "omron-fins-tcp", "ge-srtp", "modbus-strict", ""]) {
      expect(modbusFramingOf(protocol)).toBe(undefined)
      expect(modbusStationRange(protocol)).toBe(undefined)
      expect(isModbusProtocol(protocol)).toBe(false)
    }
  })
})

describe("帧格式 → 站号区间", () => {
  test("MBAP 放行整字节 0..255（网关后端设备的编号就是一字节）", () => {
    expect(modbusStationRangeOf("mbap")).toEqual(MODBUS_MBAP_STATION_RANGE)
    expect(MODBUS_MBAP_STATION_RANGE).toEqual({ min: 0, max: 255 })
  })

  test("串行帧 0..247：0 是广播，248..255 保留", () => {
    expect(modbusStationRangeOf("rtu")).toEqual(MODBUS_SERIAL_STATION_RANGE)
    expect(modbusStationRangeOf("ascii")).toEqual(MODBUS_SERIAL_STATION_RANGE)
    expect(MODBUS_SERIAL_STATION_RANGE).toEqual({ min: 0, max: 247 })
  })

  test("按协议名取区间与按帧格式取区间结果一致（两条入口不会漂）", () => {
    for (const [protocol, framing] of Object.entries(MODBUS_PROTOCOL_FRAMINGS)) {
      expect(modbusStationRange(protocol)).toEqual(modbusStationRangeOf(framing))
    }
  })
})

describe("驱动声明与区间表闭合", () => {
  test("每条 Modbus 驱动声明的 unit-id 区间等于表里的区间", () => {
    const problems: string[] = []
    for (const driver of BUILTIN_DRIVERS) {
      if (!driver.protocol.startsWith("modbus-")) continue
      const spec = (driver.connectionParameters ?? []).find((item) => item.name === "unit-id")
      if (spec === undefined) {
        problems.push(`${driver.protocol}：没有声明 unit-id`)
        continue
      }
      const range = modbusStationRange(driver.protocol)
      if (range === undefined) {
        problems.push(`${driver.protocol}：区间表里没有这一条`)
        continue
      }
      if (spec.min !== range.min || spec.max !== range.max) {
        problems.push(
          `${driver.protocol}：声明 ${spec.min}..${spec.max} / 表 ${range.min}..${range.max}`,
        )
      }
      // 站号必须在地址解析里能当默认站号用，否则 URI 里写了 unit-id 也不生效。
      if (spec.role !== "station") problems.push(`${driver.protocol}：unit-id 没声明 role=station`)
    }
    expect(problems).toEqual([])
  })

  test("解析器按声明的区间拒绝：RTU 收 247、拒 248；MBAP 收 255", () => {
    const driverOf = (protocol: string) => {
      const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
      if (driver === undefined) throw new Error(`没有驱动 ${protocol}`)
      return driver
    }
    expect(() => parsePlcUri("modbus-rtu:///dev/ttyUSB0?unit-id=247", driverOf("modbus-rtu"))).not.toThrow()
    expect(() => parsePlcUri("modbus-rtu:///dev/ttyUSB0?unit-id=248", driverOf("modbus-rtu"))).toThrow()
    expect(() =>
      parsePlcUri("modbus-rtu-over-tcp://127.0.0.1:502?unit-id=248", driverOf("modbus-rtu-over-tcp")),
    ).toThrow()
    expect(() => parsePlcUri("modbus-tcp://127.0.0.1:502?unit-id=255", driverOf("modbus-tcp"))).not.toThrow()
    // 0 在两种帧上都合法：MBAP 是「网关自己」，串行帧是广播。
    expect(() => parsePlcUri("modbus-tcp://127.0.0.1:502?unit-id=0", driverOf("modbus-tcp"))).not.toThrow()
    expect(() => parsePlcUri("modbus-rtu:///dev/ttyUSB0?unit-id=0", driverOf("modbus-rtu"))).not.toThrow()
  })
})
