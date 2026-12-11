import { describe, expect, test } from "bun:test"

import { PlcError } from "../shared/errors.ts"
import {
  CONNECTION_PARAMETERS,
  formatPlcUri,
  normalizeProtocolName,
  parsePlcUri,
  parsePlcUriShape,
  redactPlcUri,
  transportParametersOf,
} from "../shared/uri.ts"
import { BUILTIN_DRIVERS } from "../backend/drivers/index.ts"

/**
 * URI 是连接的**规范入口**，所以这里的用例全部围绕「一条字符串进去，
 * 一批强类型参数出来」这个契约，而不是围绕某个驱动的帧。
 *
 * 三类断言缺一不可：
 * 1. 正确写法能解析（含 PLC4X / Kotlin 的存量写法与别名）；
 * 2. **错写法必须报错**（未知参数、协议/传输不一致、类型不符、越界、缺目标）——
 *    静默落到默认值是本层要消灭的头号故障；
 * 3. 打码与往返：日志/回显用的值与原文是同一份，不能各拼一套。
 */

function driverOf(protocol: string) {
  const driver = BUILTIN_DRIVERS.find((item) => item.protocol === protocol)
  if (driver === undefined) throw new Error(`没有驱动 ${protocol}`)
  return driver
}

/** 断言是 `PlcError` 且带指定错误码，并把错误交回给调用方继续断言细节。 */
function expectPlcError(run: () => unknown, code: PlcError["code"]): PlcError {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(PlcError)
    const plcError = error as PlcError
    expect(plcError.code).toBe(code)
    return plcError
  }
  throw new Error("期望抛错，实际没有")
}

describe("协议名归一", () => {
  test("别名、前缀、大小写、下划线都收敛到规范名", () => {
    expect(normalizeProtocolName("s7")).toBe("siemens-s7-200smart")
    expect(normalizeProtocolName("plc4x:S7")).toBe("siemens-s7-200smart")
    expect(normalizeProtocolName("siemens-s7")).toBe("siemens-s7-200smart")
    expect(normalizeProtocolName("MODBUS_TCP")).toBe("modbus-tcp")
    expect(normalizeProtocolName("mc")).toBe("melsec-mc-tcp")
    expect(normalizeProtocolName("fins")).toBe("omron-fins-tcp")
    expect(normalizeProtocolName("modbus-rtu")).toBe("modbus-rtu")
  })
})

describe("URI 形状", () => {
  test("规范式：scheme 即协议，authority 是 host:port", () => {
    const shape = parsePlcUriShape("modbus-tcp://10.0.0.5:502?unit-id=1")
    expect(shape.protocol).toBe("modbus-tcp")
    // 规范式的传输由驱动决定，shape 里不臆造一个值。
    expect(shape.transport).toBe("")
    expect(shape.host).toBe("10.0.0.5")
    expect(shape.port).toBe(502)
    expect(shape.serialPath).toBeUndefined()
    expect(shape.params.get("unit-id")).toBe("1")
  })

  test("存量式：`s7:cotp://…` 第一段协议、第二段传输", () => {
    const shape = parsePlcUriShape("s7:cotp://127.0.0.1:102?cotp.remote-rack=0&cotp.remote-slot=1")
    expect(shape.protocol).toBe("siemens-s7-200smart")
    expect(shape.transport).toBe("cotp")
    expect(shape.host).toBe("127.0.0.1")
    expect(shape.port).toBe(102)
  })

  test("串口三斜杠：没有 authority，路径是设备文件", () => {
    const shape = parsePlcUriShape("modbus-rtu:///dev/ttyUSB0?baud-rate=19200")
    expect(shape.protocol).toBe("modbus-rtu")
    expect(shape.host).toBeUndefined()
    expect(shape.serialPath).toBe("/dev/ttyUSB0")
    expect(shape.params.get("baud-rate")).toBe("19200")
  })

  test("query 键小写化，同名多值取最后一个（与 URL 语义一致）", () => {
    const shape = parsePlcUriShape("modbus-tcp://h:502?Unit-ID=1&unit-id=2")
    expect(shape.params.get("unit-id")).toBe("2")
  })

  test("空串与非法 URL 都报 CONNECT_FAILED", () => {
    expectPlcError(() => parsePlcUriShape("   "), "CONNECT_FAILED")
    expectPlcError(() => parsePlcUriShape("modbus-tcp://h:not-a-port"), "CONNECT_FAILED")
  })
})

describe("解析为强类型参数", () => {
  test("modbus-tcp：host/port/站号/默认端口回填", () => {
    const parsed = parsePlcUri("modbus-tcp://10.0.0.5:1502?unit-id=7", driverOf("modbus-tcp"))
    expect(parsed.host).toBe("10.0.0.5")
    expect(parsed.port).toBe(1502)
    expect(parsed.protocolParams["unit-id"]).toBe(7)
    expect(parsed.station).toBe(7)
    expect(parsed.options.serial).toBeUndefined()
  })

  test("modbus-tcp：不给端口时用驱动默认 502", () => {
    const parsed = parsePlcUri("modbus-tcp://10.0.0.5", driverOf("modbus-tcp"))
    expect(parsed.port).toBe(502)
  })

  test("串口：四个串口参数成套解析（缺的走默认）", () => {
    const parsed = parsePlcUri(
      "modbus-rtu:///dev/ttyUSB0?baud-rate=19200&parity=even",
      driverOf("modbus-rtu"),
    )
    expect(parsed.host).toBeUndefined()
    expect(parsed.serialPath).toBe("/dev/ttyUSB0")
    expect(parsed.options.serial).toEqual({
      baudRate: 19200,
      dataBits: 8,
      stopBits: 1,
      parity: "even",
    })
  })

  test("串口：Windows 的 `//COM3` 与 `///COM3` 都收敛成 serialport 要的 `COM3`", () => {
    // 同一台设备确实有两种现场写法（PLC4X 的 `serial://COM3` 与 Linux 例子改名的
    // `serial:///COM3`）。留到建链才失败的话，报错是「打开失败：No such file」，
    // 看起来像驱动没装。
    for (const uri of ["modbus-rtu://COM3", "modbus-rtu:///COM3", "modbus-rtu:serial://COM3"]) {
      const parsed = parsePlcUri(uri, driverOf("modbus-rtu"))
      expect(parsed.serialPath).toBe("COM3")
      // 串口连接不允许同时带 host：两条互斥的建链路径会让 transport 二选一。
      expect(parsed.host).toBeUndefined()
      expect(parsed.port).toBeUndefined()
    }
  })

  test("串口：`//h:502` 这种「主机 + 端口」不是设备路径，照旧报缺目标", () => {
    expectPlcError(() => parsePlcUri("modbus-rtu://10.0.0.5:502", driverOf("modbus-rtu")), "CONNECT_FAILED")
  })

  test("TCP 驱动：`serialPath` 恒为 undefined（路径不会串到网络连接上）", () => {
    const parsed = parsePlcUri("modbus-tcp://10.0.0.5:502", driverOf("modbus-tcp"))
    expect(parsed.serialPath).toBeUndefined()
    expect(parsed.host).toBe("10.0.0.5")
  })

  test("S7：机架/槽位/PDU 从 URI 进来，别名（cotp.remote-*）也认", () => {
    const parsed = parsePlcUri(
      "s7:cotp://127.0.0.1:102?cotp.remote-rack=1&cotp.remote-slot=3&pdu-size=480",
      driverOf("siemens-s7-200smart"),
    )
    expect(parsed.protocolParams["rack"]).toBe(1)
    expect(parsed.protocolParams["slot"]).toBe(3)
    expect(parsed.protocolParams["pdu-size"]).toBe(480)
  })

  test("S7：不给机架/槽位时落声明里的默认值（0 / 2）", () => {
    const parsed = parsePlcUri("siemens-s7-200smart://127.0.0.1:102", driverOf("siemens-s7-200smart"))
    expect(parsed.protocolParams["rack"]).toBe(0)
    expect(parsed.protocolParams["slot"]).toBe(2)
    // 合并驱动后机型也是连接级默认值；缺省是 S200Smart（旧 siemens-s7 连接由迁移补 S1200）。
    expect(parsed.protocolParams["model"]).toBe("S200Smart")
  })

  test("MC：十六进制参数按数值解析", () => {
    const parsed = parsePlcUri(
      "melsec-mc-tcp://127.0.0.1:6000?pc-no=0xff&module-io=0x03ff&monitor-timer=0x0020",
      driverOf("melsec-mc-tcp"),
    )
    expect(parsed.protocolParams["pc-no"]).toBe(0xff)
    expect(parsed.protocolParams["module-io"]).toBe(0x03ff)
    expect(parsed.protocolParams["monitor-timer"]).toBe(0x0020)
  })

  test("FINS：station 同时是连接级站号与目标节点", () => {
    const parsed = parsePlcUri("omron-fins-udp://127.0.0.1:9600?station=1", driverOf("omron-fins-udp"))
    expect(parsed.station).toBe(1)
    expect(parsed.protocolParams["station"]).toBe(1)
  })

  test("字节序：三种写法都能落到 ABCD 记法", () => {
    const byKotlin = parsePlcUri(
      "modbus-tcp://h:502?default-payload-byte-order=BIG_ENDIAN_BYTE_SWAP",
      driverOf("modbus-tcp"),
    )
    const byPlain = parsePlcUri("modbus-tcp://h:502?byte-order=little-endian", driverOf("modbus-tcp"))
    expect(byKotlin.options.dataFormat).toBe("BADC")
    expect(byPlain.options.dataFormat).toBe("DCBA")
  })

  test("PLC4X 的 `协议.参数` 前缀被剥掉后仍命中声明", () => {
    const parsed = parsePlcUri("modbus-tcp://h:502?modbus.unit-id=5", driverOf("modbus-tcp"))
    expect(parsed.protocolParams["unit-id"]).toBe(5)
  })
})

describe("错误路径：静默落默认值必须变成报错", () => {
  test("未知参数报错，并列出该协议接受的参数名", () => {
    const error = expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?boud-rate=9600", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
    expect(error.message).toContain("boud-rate")
    const accepted = error.detail?.["accepted"] as string[]
    expect(accepted).toContain("unit-id")
    expect(accepted).toContain("byte-order")
  })

  test("前缀剥掉后仍然未知时照样报错（前缀不会吞掉拼写错误）", () => {
    expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?modbus.boud-rate=9600", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
  })

  test("协议与驱动不一致报错", () => {
    expectPlcError(
      () => parsePlcUri("modbus-udp://h:502", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
  })

  test("传输方式与驱动不一致报错（modbus-rtu:tcp:// 是配置错误）", () => {
    expectPlcError(
      () => parsePlcUri("modbus-rtu:tcp://h:502", driverOf("modbus-rtu")),
      "CONNECT_FAILED",
    )
  })

  test("整数参数写字母报错，而不是落到默认值", () => {
    expectPlcError(
      () => parsePlcUri("s7://h:102?rack=abc", driverOf("siemens-s7-200smart")),
      "CONNECT_FAILED",
    )
  })

  test("超出范围报错", () => {
    expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?unit-id=300", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
  })

  test("串口协议缺设备路径报错", () => {
    expectPlcError(
      () => parsePlcUri("modbus-rtu://h:502", driverOf("modbus-rtu")),
      "CONNECT_FAILED",
    )
  })

  test("TCP 协议缺 host 报错", () => {
    expectPlcError(() => parsePlcUri("modbus-tcp:///dev/ttyUSB0", driverOf("modbus-tcp")), "CONNECT_FAILED")
  })

  test("平台层的 ssh.* 透传，但拼写错误照样报错", () => {
    const parsed = parsePlcUri(
      "modbus-tcp://10.0.0.5:502?ssh.host=bastion&ssh.port=22&ssh.user=iot",
      driverOf("modbus-tcp"),
    )
    expect(parsed.passthrough).toEqual({ "ssh.host": "bastion", "ssh.port": "22", "ssh.user": "iot" })
    // 透传不是「什么都收」：前缀对但键拼错，仍然按未知参数报错。
    expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?sshxxx=1", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
  })

  test("现场总线不接受认证参数：写 password 明确报错", () => {
    const error = expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?password=x", driverOf("modbus-tcp")),
      "CONNECT_FAILED",
    )
    expect(error.message).toContain("password")
  })
})

describe("打码", () => {
  test("password / token / secret 一律换掉，其余键原样保留", () => {
    const redacted = redactPlcUri(
      "opcua://h:4840?username=u&password=p%40ss&token=t&security-policy=None",
    )
    expect(redacted).toBe("opcua://h:4840?username=u&password=***&token=***&security-policy=None")
  })

  test("没有 query 时原样返回", () => {
    expect(redactPlcUri("modbus-tcp://h:502")).toBe("modbus-tcp://h:502")
  })

  test("错误消息里不出现口令原文", () => {
    const driver = driverOf("modbus-tcp")
    const error = expectPlcError(
      () => parsePlcUri("modbus-tcp://h:502?password=%E4%B8%AD", driver),
      "CONNECT_FAILED",
    )
    expect(error.message).not.toContain("中")
  })
})

describe("格式化与往返", () => {
  test("formatPlcUri → parsePlcUri 往返一致", () => {
    const uri = formatPlcUri({
      driver: "modbus-tcp",
      host: "10.0.0.5",
      port: 502,
      protocolParams: { "unit-id": 3 },
      zeroBased: false,
      dataFormat: "DCBA",
      timeoutMs: 1500,
      reconnect: false,
    })
    expect(uri).toBe(
      "modbus-tcp://10.0.0.5:502?unit-id=3&zero-based=false&byte-order=DCBA&request-timeout-ms=1500&reconnect=false",
    )
    const parsed = parsePlcUri(uri, driverOf("modbus-tcp"))
    expect(parsed.host).toBe("10.0.0.5")
    expect(parsed.port).toBe(502)
    expect(parsed.station).toBe(3)
    expect(parsed.options.zeroBased).toBe(false)
    expect(parsed.options.dataFormat).toBe("DCBA")
    expect(parsed.options.timeoutMs).toBe(1500)
    expect(parsed.options.reconnect).toBe(false)
  })

  test("串口往返：路径与串口参数都不丢", () => {
    const uri = formatPlcUri({
      driver: "modbus-rtu",
      serialPath: "/dev/ttyUSB0",
      baudRate: 19200,
      parity: "even",
    })
    expect(uri).toBe("modbus-rtu:///dev/ttyUSB0?baud-rate=19200&parity=even")
    const parsed = parsePlcUri(uri, driverOf("modbus-rtu"))
    expect(parsed.serialPath).toBe("/dev/ttyUSB0")
    expect(parsed.options.serial?.parity).toBe("even")
  })

  test("格式化 Windows 串口：三斜杠写回，解析回同一个设备名", () => {
    // 与 `//COM3` 等价，但只**产生**一种形状：库的输出要能被自己的解析器读回
    // 同一个 serialport 值，否则「保存后重启，设备名变了」这类故障无从追踪。
    const uri = formatPlcUri({ driver: "modbus-rtu", serialPath: "COM3", baudRate: 19200 })
    expect(uri).toBe("modbus-rtu:///COM3?baud-rate=19200")
    expect(parsePlcUri(uri, driverOf("modbus-rtu")).serialPath).toBe("COM3")
  })

  test("十六进制参数：传声明时写 `0x`，往返是同一个数", () => {
    /**
     * `coerceParameter()` 对 `kind: "hex"` 走 `parseInt(text, 16)`：同一个 255，
     * 不带前缀写成 `255` 会被读回 **597**。所以「格式化 → 解析」这条往返对
     * 三菱的 `pc-no` / `module-io` / `monitor-timer` 只有带上 `specs` 才成立。
     *
     * 不传 `specs` 时保持原行为（十进制写法）—— 那是给只认数值的调用方的兼容路径，
     * 它不可能对 hex 参数往返，这一点写在 `PlcUriInput.specs` 的注释里。
     */
    const driver = driverOf("melsec-mc-tcp")
    const uri = formatPlcUri({
      driver: "melsec-mc-tcp",
      host: "10.0.0.5",
      port: 6000,
      protocolParams: { "pc-no": 0xff, "module-io": 0x03ff, "monitor-timer": 0x10 },
      specs: driver.connectionParameters,
    })
    expect(uri).toContain("pc-no=0xff")
    expect(uri).toContain("module-io=0x3ff")
    expect(uri).toContain("monitor-timer=0x10")
    const parsed = parsePlcUri(uri, driver)
    expect(parsed.protocolParams["pc-no"]).toBe(0xff)
    expect(parsed.protocolParams["module-io"]).toBe(0x03ff)
    expect(parsed.protocolParams["monitor-timer"]).toBe(0x10)

    // 不传 `specs`：仍是十进制文本，这里只钉住「不会自己猜一个进制」。
    const decimal = formatPlcUri({
      driver: "melsec-mc-tcp",
      host: "10.0.0.5",
      port: 6000,
      protocolParams: { "pc-no": 0xff },
    })
    expect(decimal).toContain("pc-no=255")
  })

  test("协议别名在格式化时收敛为规范名", () => {
    expect(formatPlcUri({ driver: "s7", host: "h", port: 102 })).toBe("siemens-s7-200smart://h:102")
  })

  test("十六进制参数写成 0x：传了声明时回显串能被自己读回同一个数", () => {
    /**
     * 三菱的 `pc-no` / `module-io` / `monitor-timer` 是 `kind: "hex"`，
     * `coerceParameter()` 按 `parseInt(text, 16)` 读。写成十进制 `255` 会被读回 597 ——
     * 回显串（日志、接口）与实际发出去的帧就不是同一台设备的配置。
     *
     * 两种调用都要成立：传 `specs` 时写出 `0x…`，不传时保持旧的十进制形状（向后兼容，
     * 但那样的串只对十进制参数可往返）。
     */
    const driver = driverOf("melsec-mc-tcp")
    const uri = formatPlcUri({
      driver: "melsec-mc-tcp",
      host: "10.0.0.5",
      port: 6000,
      protocolParams: { "pc-no": 0xff, "module-io": 0x03ff, "monitor-timer": 0x10, "network-no": 1 },
      specs: driver.connectionParameters,
    })
    expect(uri).toBe(
      "melsec-mc-tcp://10.0.0.5:6000?pc-no=0xff&module-io=0x3ff&monitor-timer=0x10&network-no=1",
    )
    const parsed = parsePlcUri(uri, driver)
    // 往返不丢数：十进制 1 的 `network-no` 仍是 1，十六进制那三项各回各的值。
    // 用 `toMatchObject` 而不是 `toEqual`：解析会把声明里带 `default` 的参数一并补齐
    // （`station` 这类没写进串的项也会出现），那是解析器的契约，不是本用例要钉的东西。
    expect(parsed.protocolParams).toMatchObject({
      "pc-no": 0xff,
      "module-io": 0x03ff,
      "monitor-timer": 0x10,
      "network-no": 1,
    })

    // 不传声明：仍按十进制写（老调用方的行为不变）。
    expect(
      formatPlcUri({ driver: "melsec-mc-tcp", host: "h", port: 6000, protocolParams: { "pc-no": 255 } }),
    ).toBe("melsec-mc-tcp://h:6000?pc-no=255")
  })
})

describe("参数清单", () => {
  test("连接级通用参数只有零基与字节序（其余都归协议）", () => {
    expect(CONNECTION_PARAMETERS.map((item) => item.name)).toEqual(["zero-based", "byte-order"])
  })

  test("串口传输带齐五个串口参数，TCP/UDP 不带", () => {
    expect(transportParametersOf("serial").map((item) => item.name)).toEqual([
      "baud-rate",
      "data-bits",
      "stop-bits",
      "parity",
      "connect-timeout-ms",
      "request-timeout-ms",
      "reconnect",
    ])
    expect(transportParametersOf("tcp").map((item) => item.name)).toEqual([
      "connect-timeout-ms",
      "request-timeout-ms",
      "reconnect",
    ])
  })

  test("只有「这条线怎么接」的四项标 link；超时与重连是链路上的行为，不标", () => {
    // 界面按 `link` 把串口设备名与这四项放进同一格「串口链路」，
    // 超时/重连留在「传输参数」—— 与 TCP 连接同一个位置。
    // 若判据退化成 `transport === "serial"`，串口连接会把超时挪走，
    // 于是同一个参数在两种连接里位于两个不同分组。
    const links = transportParametersOf("serial")
      .filter((item) => item.link === true)
      .map((item) => item.name)
    expect(links).toEqual(["baud-rate", "data-bits", "stop-bits", "parity"])
    expect(transportParametersOf("tcp").some((item) => item.link === true)).toBe(false)
  })

  test("每个内置驱动都声明了自己的连接参数，且站号角色只有一份", () => {
    for (const driver of BUILTIN_DRIVERS) {
      const stationSpecs = (driver.connectionParameters ?? []).filter((item) => item.role === "station")
      expect(stationSpecs.length).toBeLessThanOrEqual(1)
    }
    expect(driverOf("modbus-tcp").connectionParameters?.map((item) => item.name)).toEqual(["unit-id"])
    expect(driverOf("siemens-s7-200smart").connectionParameters?.map((item) => item.name)).toEqual([
      "rack",
      "slot",
      "model",
      "pdu-size",
    ])
    expect(driverOf("ge-srtp").connectionParameters ?? []).toEqual([])
  })
})
