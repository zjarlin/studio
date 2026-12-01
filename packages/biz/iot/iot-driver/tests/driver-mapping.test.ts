import { describe, expect, test } from "bun:test"
import { connectionOptionsOf, resolvePlcDriver } from "../backend/mapping/driver-mapping.ts"

const base = { name: "x", timeoutMillis: 0, intervalMillis: 1000, enabled: true }

describe("connectionOptionsOf", () => {
  test("Kotlin 存量串：别名与未实现参数都能过", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "MODBUS_TCP",
      driverId: "plc4x:modbus-tcp",
      connectionString: "modbus-tcp:tcp://192.0.2.20:502?default-unit-identifier=7&avoid-byte-counts=3,24",
    })
    expect(out.driver).toBe("modbus-tcp")
    expect(out.host).toBe("192.0.2.20")
    expect(out.port).toBe(502)
    expect(out.station).toBe(7)
  })

  test("S7：cotp.remote-rack/slot 真的进协议参数（不是解析完就丢）", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "S7",
      driverId: "plc4x:s7",
      connectionString: "s7:cotp://192.0.2.30:102?cotp.remote-rack=1&cotp.remote-slot=3",
    })
    expect(out.driver).toBe("siemens-s7")
    expect(out.host).toBe("192.0.2.30")
    expect(out.protocolParams).toMatchObject({ rack: 1, slot: 3 })
  })

  test("MC：网络号/PC 号/监视定时器一路传到会话", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "MELSEC_MC_TCP",
      driverId: "plc4x:melsec-mc-tcp",
      connectionString: "melsec-mc-tcp:tcp://192.0.2.50:6000?network-no=1&pc-no=0x20&station=4",
    })
    expect(out.protocolParams).toMatchObject({ "network-no": 1, "pc-no": 0x20, station: 4 })
    expect(out.station).toBe(4)
  })

  test("串口：串口参数既不丢在解析层，也不重复写两遍", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "MODBUS_RTU",
      driverId: "plc4x:modbus-rtu",
      connectionString: "modbus-rtu:serial:///dev/ttyUSB0?serial.baud-rate=19200",
    })
    expect(out.baudRate).toBe(19200)
    // 串口参数属于传输层：没有再进 protocolParams 一份。
    expect(out.protocolParams?.["baud-rate"]).toBeUndefined()
  })

  test("串口：参数成套传下去", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "MODBUS_RTU",
      driverId: "plc4x:modbus-rtu",
      connectionString: "modbus-rtu:serial:///dev/ttyUSB0?serial.baud-rate=19200&serial.parity=even",
    })
    expect(out.driver).toBe("modbus-rtu")
    expect(out.serialPath).toBe("/dev/ttyUSB0")
    expect(out.baudRate).toBe(19200)
    expect(out.parity).toBe("even")
  })

  test("FINS：driverId=fins 按传输选 tcp/udp", () => {
    const udp = connectionOptionsOf({
      ...base,
      protocolCode: "FINS",
      driverId: "fins",
      connectionString: "fins:udp://192.0.2.40:9600?station=3",
    })
    expect(udp.driver).toBe("omron-fins-udp")
    expect(udp.station).toBe(3)
  })

  test("FINS：规范式串里的 -udp 后缀决定传输，driverId 仍是协议族别名也不丢", () => {
    // `fins` 是「协议族」driverId，传输由连接串决定。规范式写法把传输写在协议名里
    // （shape.transport 为空），只认 scheme 第二段会把它判成 TCP 并改写协议段 ——
    // 用户选的是 UDP，跑起来发 TCP 握手。
    const canonical = connectionOptionsOf({
      ...base,
      protocolCode: "FINS",
      driverId: "fins",
      connectionString: "omron-fins-udp://192.0.2.40:9600?station=3",
    })
    expect(canonical.driver).toBe("omron-fins-udp")
    expect(canonical.station).toBe(3)

    // 存量式与规范式必须同解。
    const legacy = connectionOptionsOf({
      ...base,
      protocolCode: "FINS",
      driverId: "fins",
      connectionString: "fins:udp://192.0.2.40:9600?station=3",
    })
    expect(legacy.driver).toBe("omron-fins-udp")
  })

  test("串口变体不会被 -tcp 后缀规则误判（`-over-tcp` 不是串口，`modbus-rtu` 是）", () => {
    const overTcp = connectionOptionsOf({
      ...base,
      protocolCode: "MODBUS_RTU_OVER_TCP",
      driverId: "plc4x:modbus-rtu-over-tcp",
      connectionString: "modbus-rtu-over-tcp://192.0.2.20:502",
    })
    expect(overTcp.driver).toBe("modbus-rtu-over-tcp")
    expect(overTcp.host).toBe("192.0.2.20")
  })

  test("驱动换了但串里协议名旧：按 driverId 收敛", () => {
    const out = connectionOptionsOf({
      ...base,
      protocolCode: "MODBUS_TCP",
      driverId: "plc4x:modbus-tcp",
      connectionString: "modbus-udp:udp://192.0.2.20:502",
    })
    expect(out.driver).toBe("modbus-tcp")
  })

  test("缺目标主机明确报错", () => {
    expect(() =>
      connectionOptionsOf({
        ...base,
        protocolCode: "MODBUS_TCP",
        driverId: "plc4x:modbus-tcp",
        connectionString: "modbus-tcp:tcp:///dev/ttyUSB0",
      }),
    ).toThrow()
  })
})
