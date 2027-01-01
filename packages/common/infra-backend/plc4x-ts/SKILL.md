---
name: plc4x-ts
description: Use when calling or editing @zjarlin/plc4x-ts, ctx.plc.connect, Plc4x, Modbus, S7, MC, FINS, GE SRTP, OPC UA, MQTT, or IEC 104. Connection, point table, address, quality, and engineering samples for this package only.
---

```ts
import { Context } from "@deepseek-ai/cordis"
import { Plc4x } from "@zjarlin/plc4x-ts"
import { isGood } from "@zjarlin/plc4x-ts/shared"

const ctx = new Context()
await ctx.plugin(Plc4x, { timeoutMs: 3_000 })

const line = await ctx.plc.connect("modbus-tcp://10.0.0.5:502?unit-id=1", [
  { id: "line1.speed", address: "holding:0", dataType: "uint16", scale: 0.1, unit: "m/s" },
  { id: "line1.run", address: "coil:0", dataType: "bool" },
  { id: "line1.setpoint", address: "holding:1", dataType: "uint16", access: "readwrite" },
])

const speed = await line.read("line1.speed")
if (!isGood(speed)) console.log(speed.error?.code, speed.value)
else console.log(speed.value, speed.timestamp)

const written = await line.write("line1.setpoint", 150)
for await (const sample of line.subscribe(["line1.speed"])) {
  console.log(sample.value, sample.quality)
  break
}
await line.close()
const closed = await line.read("line1.speed")
closed.quality // "bad"
closed.error?.code // "CLOSED"
closed.value // undefined
```

```ts
const tunneled = await ctx.plc.connect(
  "modbus-tcp://10.0.0.5:502?unit-id=1" +
    "&ssh.host=gateway.example.com&ssh.port=22&ssh.user=iot" +
    "&ssh.password=secret&ssh.fingerprint=SHA256:abc",
)
const keyed = await ctx.plc.connect(
  "modbus-tcp://10.0.0.5:502?unit-id=1" +
    "&ssh.host=gateway.example.com&ssh.user=iot&ssh.private-key=/keys/iot&ssh.passphrase=x",
)
```

```ts
const opc = await ctx.plc.connect("opc.tcp://10.0.0.5:4840?security-policy=Basic256Sha256&security-mode=Sign")
const opcNode = await opc.read("ns=2;s=Line.Speed")
for await (const sample of opc.subscribe(["ns=2;s=Line.Speed"])) break
await opc.close()

const mqtt = await ctx.plc.connect("mqtt://10.0.0.5:1883")
const mqttValue = await mqtt.read("plant/line1/speed#/temperature")
for await (const sample of mqtt.subscribe(["plant/line1/speed#/temperature"])) break
await mqtt.close()

const iec = await ctx.plc.connect("iec104:tcp://10.0.0.5:2404?common-address=1")
const iecValue = await iec.read("1/4001")
const iecWritten = await iec.write("45/6001", true)
for await (const sample of iec.subscribe(["3001"])) break
await iec.close()
```

```ts
import { BUILTIN_DRIVERS } from "@zjarlin/plc4x-ts/backend"

const s7 = await ctx.plc.connect("s7:cotp://10.0.0.5:102?cotp.remote-rack=0", [
  { id: "line1.speed", address: "DB1.DBW0", dataType: "int16" },
])
await s7.read("line1.speed")
await s7.close()
ctx.plc.protocols()
ctx.plc.driver("modbus-tcp")
ctx.plc.inspectDrivers()
ctx.plc.describeDrivers()
await ctx.plc.listSerialPorts()
await ctx.plc.probe("modbus-tcp://10.0.0.5:502?unit-id=1")
const extra = BUILTIN_DRIVERS.find((item) => item.protocol === "modbus-tcp")
if (extra !== undefined) {
  const unsubscribe = ctx.plc.register(extra)
  unsubscribe()
}
ctx.plc.onLog = (level, message, detail) => {}
```

```ts
import { BUILTIN_DRIVERS, PlcConnectionImpl, createTransport } from "@zjarlin/plc4x-ts/backend"

const driver = BUILTIN_DRIVERS.find((item) => item.protocol === "modbus-tcp")
if (driver === undefined) throw new Error("缺少 modbus-tcp 驱动")
const connection = new PlcConnectionImpl({
  id: "line1",
  driver,
  transport: createTransport({ kind: driver.transportKind, host: "10.0.0.5", port: 502 }),
  timeoutMs: 3_000,
  station: 1,
  tags: [{ id: "line1.speed", address: "holding:0", dataType: "uint16" }],
})
await connection.connect()
await connection.read("line1.speed")
await connection.read({ address: "40001", dataType: "uint16" })
await connection.close()
```

```ts
import { ClientRuntime } from "@zjarlin/plc4x-ts/device"

const runtime = await ClientRuntime.open({
  plcTimeoutMillis: 3_000,
  addresses: {
    tagOf: (_connection, address, direction) => ({
      id: `${direction}:${address}`,
      address,
      dataType: "uint16",
      access: direction === "write" ? "write" : "read",
    }),
  },
  clients: [],
})
```

```ts
import { authorityOf, formatPlcUri, redactPlcUri } from "@zjarlin/plc4x-ts/shared"

authorityOf("::1", 502)
const mc = BUILTIN_DRIVERS.find((item) => item.protocol === "melsec-mc-tcp")
formatPlcUri({
  driver: "melsec-mc-tcp",
  host: "10.0.0.5",
  port: 6000,
  protocolParams: { "pc-no": 0xff, "network-no": 0, station: 1 },
  specs: mc?.connectionParameters,
})
redactPlcUri("modbus-tcp://10.0.0.5:502?unit-id=1&password=secret")
```

```ts
const uris = [
  "modbus-tcp://10.0.0.5:502?unit-id=1",
  "modbus-tcp://[::1]:502?unit-id=1",
  "siemens-s7-200smart://10.0.0.5:102?rack=0&slot=1&model=S1200",
  "melsec-mc-tcp://10.0.0.5:6000?network-no=0&pc-no=0xFF&station=1",
  "omron-fins-tcp://10.0.0.5:9600?station=1&client-node=10",
  "omron-fins-udp://10.0.0.5:9600?station=1&client-node=10",
  "ge-srtp://10.0.0.5:18245",
  "mewtocol://10.0.0.5:2049?station=1",
  "bacnet://10.0.0.5:47808",
  "mtsics://10.0.0.5:1701",
  "ab-eth://10.0.0.5:44818",
  "fanuc://10.0.0.5:8193",
  "modbus-rtu:///dev/ttyUSB0?baud-rate=9600&parity=even&unit-id=1",
  "modbus-rtu://COM3?baud-rate=19200",
  "dlt645:///dev/ttyUSB0?meter-address=000000000001",
  "cjt188-over-tcp://10.0.0.5:37121?meter-address=000000000001",
  "can-tcp://10.0.0.5:502?can-id=0x123",
]
```

```ts
const addresses = {
  modbus: ["40001", "30005", "10001", "1", "holding:0", "coil:5", "40001.3", "s=2;format=DCBA;40001.0"],
  s7: ["DB1.DBW10", "DB1.DBX10.3", "M10.0", "I0.0", "Q0.0", "V100", "model=S1500;DB1.DBW0"],
  mc: ["D100", "M0", "X1F", "ZR512", "station=2;D100"],
  ge: ["R1", "I1", "Q1", "AI5", "AQ5", "SA1"],
  fins: ["D100", "D100.3", "CIO10", "W1.5", "TIM10"],
  iec104Read: ["3001", "1/4001"],
  iec104Write: ["45/6001", "46/6002", "50/6101", "103/0"],
  mqtt: ["plant/line1/speed", "plant/line1/speed#/temperature"],
  opcua: ["ns=2;s=Line.Speed"],
}
const format = tag.dataFormat ?? addressFormat ?? connectionDataFormat ?? driverDefault
```

```ts
import {
  MODBUS_SERIAL_DATA_BITS,
  convertPlc4xAddress,
  modbusFramingOf,
  modbusOffsetOf,
  modbusReferenceOf,
  modbusSerialDataBitsOf,
  modbusStationRange,
  plc4xPointTag,
  plcDataTypeSpec,
  plcTypeBytes,
} from "@zjarlin/plc4x-ts/shared"

modbusStationRange("modbus-tcp")
modbusStationRange("modbus-rtu-over-tcp")
modbusFramingOf("modbus-udp")
MODBUS_SERIAL_DATA_BITS
modbusSerialDataBitsOf("modbus-rtu")
modbusSerialDataBitsOf("modbus-ascii-over-tcp")
modbusSerialDataBitsOf("modbus-tcp")
modbusReferenceOf(0, "holding-register", "modicon")
modbusOffsetOf(40001, "holding-register", "modicon")
plcDataTypeSpec("float32")?.type
plcTypeBytes("LREAL")

convertPlc4xAddress("holding-register:419:REAL{unit-id: 7, byte-order: 'LITTLE_ENDIAN'}", "modbus-tcp")
convertPlc4xAddress("%DB1.DBW0:INT", "siemens-s7-200smart")
plc4xPointTag({ id: "read:flow", address: "holding-register:1:INT", protocol: "modbus-tcp" })
```

```ts
import {
  applyEngineering,
  engineeringOf,
  readingOfSample,
  readingWithEngineering,
  removeEngineering,
} from "@zjarlin/plc4x-ts/shared"

const point = { quadratic: 0, scale: 0.1, offset: 0 }
engineeringOf(point)
applyEngineering(150, point)
removeEngineering(15, point)
const reading = readingOfSample(speed, point)
readingWithEngineering(reading, point)
```

```ts
// 消防网关：现场网关拨入，平台监听。网关不是 PlcDriver，不进 SCADA 设备/点表。
import { InboundTcpServer } from "@zjarlin/plc4x-ts/inbound"
import { GATEWAY_ADAPTERS, pointStatusOf } from "@zjarlin/plc4x-ts/gateway"

const server = new InboundTcpServer({
  port: 4196,
  // 每条连接新建一个分帧器，粘包/拆包状态不会串连接
  createDecoder: () => GATEWAY_ADAPTERS.HX.createFrameDecoder(),
  onFrame(connection, frame) {
    const { signals, replies } = GATEWAY_ADAPTERS.HX.decode(frame)
    for (const signal of signals) {
      signal.protocolKey // "HX" | "CTRL_MON"
      signal.event       // FIRE / FAULT / FEEDBACK / HEARTBEAT …
      signal.phase       // OCCUR / RECOVER / STATUS
      pointStatusOf(signal.event, signal.phase) // fire / fault / idle …
      signal.pointKey    // 慧消：二次码原文；九盛：`主机-回路-地址`
    }
    for (const reply of replies) void connection.write(reply) // 如九盛心跳回 131
  },
})
await server.listen()
```

```ts
import { GATEWAY_ADAPTERS } from "@zjarlin/plc4x-ts/gateway"

// 业务层只填统一动作，命令码由各厂家实现各自翻译
const hxControl = GATEWAY_ADAPTERS.HX.encodeControl({
  action: "start", secondaryCode: "001001-004", vendorType: 0x4c, hostNo: 1, loopNo: 1, addrNo: 4, panelKind: "loop",
})
const ctrlControl = GATEWAY_ADAPTERS.CTRL_MON.encodeControl({
  action: "start", deviceNo: 1001, hostNo: 1, diskNo: 2, lineNo: 6, // 多线盘走 10/11，带 loopNo/addrNo 走 4/5
})
GATEWAY_ADAPTERS.HX.encodeClock?.(new Date()) // 九盛没有独立校时帧（undefined），改在设备信息帧 decode 时自动回写 138
```

```ts
import { createTransport } from "@zjarlin/plc4x-ts/backend"
import { TraceTransport, hexDump, probeTcp } from "@zjarlin/plc4x-ts/debug"

const probe = await probeTcp({ host: "10.0.0.5", port: 502, timeoutMs: 2_000 })
const traced = new TraceTransport(createTransport({ kind: "tcp", host: "10.0.0.5", port: 502 }), {
  limit: 256,
  onEntry: (entry) => console.log(entry.seq, entry.direction, entry.bytes.length),
})
traced.dump()
hexDump(Uint8Array.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x01, 0x03]))
```

```ts
import {
  createWebSerialConnection,
  listGrantedWebSerialPorts,
  requestWebSerialPort,
  webSerialSupported,
} from "@zjarlin/plc4x-ts/web"

if (webSerialSupported()) {
  const port = (await listGrantedWebSerialPorts())[0] ?? (await requestWebSerialPort())
  const web = createWebSerialConnection({
    uri: "modbus-rtu:///web-serial?baud-rate=9600&data-bits=8&stop-bits=1&parity=none&unit-id=1",
    port,
    tags: [{ id: "line1.speed", address: "holding:0", dataType: "uint16" }],
  })
  await web.connect()
  await web.read("line1.speed")
  await web.close()
}
```

```ts
const codes = [
  "INVALID_ADDRESS",
  "UNSUPPORTED_ADDRESS",
  "INVALID_VALUE",
  "UNSUPPORTED_OPERATION",
  "CONNECT_FAILED",
  "CONNECTION_LOST",
  "NOT_CONNECTED",
  "TIMEOUT",
  "PROTOCOL_ERROR",
  "DEVICE_ERROR",
  "NOT_FOUND",
  "CLOSED",
  "INTERNAL",
] as const
```
