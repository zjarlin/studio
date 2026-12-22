# 驱动开发指南（本仓库内约定）

一个协议族 = 一个 `backend/drivers/<family>/` 目录（或 `<family>.ts`），只做三件事：

1. **地址解析**（纯函数，不碰 IO）：把 `PlcTag.address` 文本 → `PlcAddress`；
2. **帧编解码**（`PlcSession`）：把「读/写请求」变成线上字节，把响应剥成裸数据字节；
3. **驱动声明**（`PlcDriver`）：`protocol` / `transportKind` / `defaultPort` /
   `defaultDataFormat` / `capabilities` / `byteWidth` / **`connectionParameters`**。

> 协议专属的线上字节细节写在各自的 `docs/<family>*.md` 里（见 `docs/siemens-s7.md`）。

## 连接参数：只声明一次，两端都读它

协议自己需要的、**一条连接一份**的参数（机架、槽位、站号、网络号、串口波特率…）写成
`connectionParameters: readonly PlcParameterSpec[]`：

```ts
connectionParameters: [
  { name: "rack", aliases: ["remote-rack", "cotp.remote-rack"],
    title: "机架号", kind: "int", min: 0, max: 7, default: 0 },
  { name: "slot", aliases: ["remote-slot", "cotp.remote-slot"],
    title: "槽位号", kind: "int", min: 0, max: 31, default: 2 },
]
```

三条纪律，缺一条就会出现「配了不生效」：

1. **别名收全**：PLC4X（`cotp.remote-rack`）、Kotlin（`default-unit-identifier`）、本包
   （`unit-id`）、现场口语（`slave`）都写进 `aliases`，解析时一并向规范名收敛。
   别名不收的后果是升级后老连接串按「未知参数」报错，或者更糟 —— 静默落默认值。
2. **必须接线**：声明只是让 URI 能解析，值要真的进 `createSession()` 用的那条路径
   （`context.protocolParams` → 组帧代码）。`tests/uri-wiring.test.ts` 断的是
   **线上字节**：`unit-id` 落进 MBAP 头、`rack`/`slot` 落进 COTP TSAP 末字节、
   MC 五项落进 3E 帧头。加参数时照同一个文件补一条。
3. **不要往 `PlcConnectOptions` 加协议专用顶层字段**。那个 schema 是两条入口共用的
   「目标 + 传输」契约，加一个协议字段就意味着「另一个协议的连接也能带这个键」，
   而它对那个协议毫无意义 —— 这正是 URI + `connectionParameters` 要消灭的形态。

`default` 写了就等于「URI 不给时用这个值」，与驱动内部原来的硬编码常量必须一致
（改默认值等于改现场行为，属于需要评审的改动）。`role: "station"` 只标在「这条连接默认
打给哪一站」那一个参数上（Modbus 的 `unit-id`、MC / FINS 的 `station`），连接层据此填
`PlcAddressDefaults.station`，不要让驱动自己在 `connect()` 里再猜一遍。

**区间不要复制**：如果某个参数的合法范围已由协议结构性事实决定（帧格式、报文长度），
把那张表放进 `shared/` 并用函数暴露，`connectionParameters` 里调它，不要让声明与
解析器各写一份。Modbus 站号就是例子：`shared/modbus.ts` 的 `modbusStationRangeOf(framing)`
是唯一答案，驱动声明、浏览器表单、点位编辑器三处消费同一个函数（`tests/modbus-station.test.ts`
钉住「声明 == 表」）。

认证（`username` / `password` / `token`）**不写进 `connectionParameters`**：声明
`supportsAuth: true` 就会自动接受 `AUTH_PARAMETERS` 那三个键，并保证日志/回显里
`redactPlcUri()` 把它们换成 `***`。现场总线协议一律不声明（写了密码应当报错，而不是被丢掉）。

## 硬约束

- **禁止自己建 socket**。传输一律用 `context.transport`（`open/close/transact/send/onLoss`），
  这样同一份协议代码能跑 TCP、UDP、串口和测试假传输。
- **会话只管帧**。数据类型、字节序重排、工程换算、质量与时间戳都在 `PlcConnectionImpl` 里，
  驱动**不得**再实现一遍（否则 `dataFormat` 会叠两次）。
- `read()` 的返回值语义（不能混）：
  - `request.bit === true` → 返回**每字节一个 0/1**，长度 = 位个数；
  - `request.bit === false` → 返回**协议自然字序的原始字节**，长度 = `request.bytes`。
- 设备/协议失败**抛 `PlcError`**（`DEVICE_ERROR` / `PROTOCOL_ERROR` / `UNSUPPORTED_ADDRESS` …），
  由连接层统一转成 `quality: 'bad'` 的样本。**不要**自己 catch 成默认值。
- 地址解析失败抛 `invalidAddress(raw, 原因)`；语法对但该协议不支持这种组合抛
  `unsupportedAddress(raw, 原因)`。两者都是 `PlcError`。
- `capabilities` 必须诚实：`maxBytesPerRequest` 是**单次报文**上限，连接层靠它切段；
  声明过大 = 现场大点表必炸。
- **禁止 `any`**（ESLint error）。`noUncheckedIndexedAccess` 开着：数组下标要么先判长度，
  要么写 `arr[i]!`（并在注释里说明长度已保证）。
- 注释用**中文**，写「为什么」而不是「做了什么」。Prettier：无分号、双引号、行宽 100。

## 可复用的工具

| 需要什么 | 用这个                                                                                     |
| -------- | ------------------------------------------------------------------------------------------ |
| 拼报文   | `backend/frame.ts` 的 `FrameBuilder`（`u8/u8s/u16be/u16le/u32be/bytes/ascii/pad/toBytes`） |
| 拆报文   | `FrameReader`（`u8/u16be/u16le/u32be/readBytes/rest/ascii/skip/expectEnd`，全部越界检查）  |
| 长度预检 | `expectLength(bytes, min, label)`                                                          |
| 十六进制 | `toHexUpper` / `fromHexUpper` / `bytesToAscii` / `asciiToBytes`                            |
| CRC/LRC  | `crc16Modbus` / `lrcModbus`                                                                |
| 事务号   | 自己用闭包计数，参考 `drivers/modbus/framing.ts` 的 `createIdCounter`                      |

## 测试

- 用 `tests/fake-transport.ts` 的 `FakeTransport`：`new FakeTransport(handler)`，
  `handler` 收到发出的帧、返回设备应答帧；`transport.sent` 记录所有发出的帧。
- 断言两件事：**发出的帧逐字节正确**、**响应能解回正确值**。
- 至少覆盖：正常读、正常写、异常响应（→ bad 样本 + 正确错误码）、地址解析表。
- **连接参数要断线上字节**：新加的 `connectionParameters` 在 `tests/uri-wiring.test.ts` 里
  补一条「URI 给值 → 发出的帧里是那个值」+「不给 → 与原来的硬编码一致」。
  只断「解析出来的对象里有这个键」是不够的：上一版就是这样丢了 `rack`/`slot`
  （值解析出来了，`createSession()` 没接，表现是「串里写了 rack=1，连上还是按 0 读」）。
- 运行：`bun test tests`（整个包，含 URI 与接线用例）或
  `bun test tests/<family>.test.ts`（单个协议族）。工作目录是本包根。

## 参考实现

`backend/drivers/modbus/` 是唯一完整样例：`address.ts`（解析）、`framing.ts`（组帧收帧）、
`session.ts`（读写会话）、`index.ts`（驱动声明与注册表条目）。
