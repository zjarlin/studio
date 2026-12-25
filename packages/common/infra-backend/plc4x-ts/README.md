# @zjarlin/plc4x-ts

统一的 PLC 抽象层：**连接 + 点表 + 结构化地址 + 质量与时间戳**。协议实现与业务解耦，
业务代码只认「一个点位的一次采样」，不需要知道底下是 Modbus、S7、MC 还是 FINS。

本包是上游 [`ts-communication`](https://gitee.com/woshixiaoao1/ts-communication.git)
（npm 包 `ts-communication` 1.1.0，作者 X Communication，commit `72db3d5`）的 TypeScript
重写与衍生实现。上游的 API 是 `ConnectServer` / `ReadInt16` / `WriteFloat` 这类字符串方法，
每次调用都返回 `OperateResult`，调用方要在业务里反复判 `IsSuccess`、再判 `Content` 空不空。
本包把它改成**面向点表**的两件事：`read(target)` 与 `write(target, value)`，
返回值统一是带质量与时间戳的 `PlcSample`。上游版权与许可声明保留在
[`LICENSE.upstream`](./LICENSE.upstream) 与 [`NOTICE`](./NOTICE)。

## 在 studio 里的位置

本包是 studio 的 `common` 能力包（`studio/packages/common/infra-backend/plc4x-ts`），**只有 `shared` + `backend`
两半，没有前端半边**。`shared/` 是纯类型与纯函数，浏览器可以直接 import；`backend/` 是 Cordis
服务与 socket 驱动，只能在 Node / Bun 侧跑。

它不自己产生采集节拍、不落库、不开 HTTP 路由：**什么时候采、采到什么算有效，归调用方**
（本仓是 `studio/lib/biz/iot` 的采集器与 `IotAssembly` 轮询）。协议之外的调度、告警、
组态画面一概不认识。

Agent 使用与维护约定（职责边界、最小示例、生命周期、验证命令）见 [`AGENTS.md`](./AGENTS.md)；
新增协议族见 [`docs/driver-authoring.md`](./docs/driver-authoring.md)。

## 快速开始

### 在 Cordis 里用

```ts
import { Context } from "@deepseek-ai/cordis"
import { Plc4x } from "@zjarlin/plc4x-ts"

const ctx = new Context()
// 插件是异步启动的：不 await 直接读 `ctx.plc` 会拿到 undefined
// （不是「注册失败」，只是还没起来）。
await ctx.plugin(Plc4x, { timeoutMs: 3_000 })

// 连接一律用 URI（与 Apache PLC4X 同形）：目标、协议参数、认证全在一条串里。
const line = await ctx.plc.connect("modbus-tcp://10.0.0.5:502?unit-id=1", [
  { id: "line1.speed", address: "holding:0", dataType: "uint16", scale: 0.1, unit: "m/s" },
  { id: "line1.run", address: "coil:0", dataType: "bool" },
  { id: "line1.setpoint", address: "holding:1", dataType: "uint16", access: "readwrite" },
])

const speed = await line.read("line1.speed")
if (speed.quality !== "good") {
  console.warn("采集失败", speed.error?.code, speed.error?.message)
} else {
  console.log(speed.value, speed.timestamp)
}

const many = await line.readMany(["line1.speed", "line1.run", "line1.setpoint"])

const written = await line.write("line1.setpoint", 150)
console.log(written.quality, written.error?.code)

await ctx.plc.close(line.id)
```

连接 URI 的形状与三条纪律：

```
<protocol>://<host>:<port>?<key>=<value>&…
```

1. **一个协议一条参数表**：`rack` / `slot` 只对 S7 有效，`network-no` / `pc-no` 只对 MC 有效，
   `station` 只对 MC / FINS 有效。写错协议不接受的参数会**报错并列出该协议接受的键**
   （`detail.accepted`），不会静默落到默认值。
2. **未知参数一律报错**。`?boud-rate=9600` 必须是错误 —— 静默落默认的症状是「连上了但读错区/超时」，
   比一条 400 难查一个数量级。读存量数据时才用宽容入口 `createFromConnectionString()`
   （把未实现的键收进 `ignored` 并打 warn 日志）。
3. **日志与回显只用 `connection.uri`**（已打码），或自己调 `redactPlcUri()`。凭据按 PLC4X 惯例放在
   query（`?username=…&password=…`），只有声明了 `supportsAuth` 的驱动接受；当前 26 个现场总线协议
   全部 `false`，写了会得到「不接受认证参数」的明确报错。
   被接受的凭据会随 `PlcSessionContext.auth` 进握手，**不**留在 `uri` 里；
   扁平入口的 `auth: { username, password, token }` 与 URI query 完全同义（同一条校验、同一份打码）。

### 经 SSH 跳板机或 EasyTier 连接

TCP 设备在内网时，可在同一条 URI 里追加 `ssh.*` 参数。目标主机地址也可以直接填写
EasyTier 虚拟 IP 或主机名；EasyTier 只负责提供可达路由，不需要改动协议连接串。

```ts
const line = await ctx.plc.connect(
  "modbus-tcp://10.0.0.5:502?unit-id=1" +
    "&ssh.host=gateway.example.com&ssh.port=22&ssh.user=iot&ssh.password=secret",
)
```

认证支持 `ssh.password` 或 `ssh.private-key`（可配 `ssh.passphrase`），并用可选的
`ssh.fingerprint` 固定主机公钥（OpenSSH `SHA256:…` 格式）。隧道只支持 TCP；串口与 UDP
不能经端口转发。SSH 客户端使用可选依赖 `ssh2`，宿主执行 `bun add ssh2` 后才会在首次建立
隧道时动态装载；不安装不影响直连和其它协议。

两种写法都认，但**只产生一种**：

| 写法 | 例子 | 用途 |
| --- | --- | --- |
| 规范式 | `siemens-s7-200smart://10.0.0.5:102?rack=0&slot=1&model=S1200` | 新代码一律用它；传输由驱动 `transportKind` 决定 |
| 存量式 | `s7:cotp://10.0.0.5:102?cotp.remote-rack=0` | Kotlin 时期存进数据库的连接串，`createFromConnectionString()` 读 |

入口串上还有两条**必须**认的边界，都有用例守着（`tests/uri-entry.test.ts`）：

- **`plc4x:` 是命名空间，不是协议段**。平台驱动目录的 `driverId` 就长这样
  （`plc4x:s7`、`plc4x:modbus-tcp`），复制出来的串必须能直接 `connect()`；
  解析前先剥掉它，否则会报「未注册的 PLC 协议：plc4x」。
- **存量式的第二段决定变体**。`fins:udp://10.0.0.5:9600` 是 `omron-fins-udp`，
  不是 `omron-fins-tcp` 再报「传输方式不一致」；`melsec:udp://`、`modbus:serial://` 同理
  （表在 `shared/uri.ts` 的 `TRANSPORT_QUALIFIED_PROTOCOLS`）。真配错照样拦：
  `modbus-rtu:tcp://` 是串口协议写了 TCP。

IPv6 现场写 `modbus-tcp://[::1]:502`：`formatPlcUri()` 会自动补方括号，
不补的话 `new URL` 直接抛「不是合法的 URL」，而看不出是少写了一对括号。

扁平的 `connect({ driver, host, port, station, … })` 仍然接受（迁移期脚本），它与 URI 走同一个
`resolve()`，最终都会被 `formatPlcUri()` 归一成一条打码 URI，语义只有一套。

`ctx.plc` 上除 `connect(uri, tags?)` 外还有：

| 方法                     | 作用                                             |
| ------------------------ | ------------------------------------------------ |
| `create(uri \| options)` | 只装配不建链（测试替身、先登记后按需连）         |
| `createFromConnectionString(cs, { name?, tags? })` | 读存量连接串，未知参数收进 `ignored` 并 warn |
| `get(id)` / `list()`     | 按连接名取 / 列出全部连接名（排序后）            |
| `registerTags(id, tags)` | 给已有连接补点位                                 |
| `close(id)`              | 关闭并摘除（不存在时静默返回）                   |
| `protocols()`            | 当前生效的协议名                                 |
| `register(driver)`       | 注册驱动，返回退订函数（交给 `ctx.effect`）      |
| `inspectDrivers()`       | 各协议名的注册层数，排查「谁压了谁」             |
| `onLog`                  | 可替换的日志出口，默认写 console、`debug` 不输出 |

插件卸载时会把所有连接一起 `close()`，不留半开 socket。

### 不用 Cordis，直接装配

```ts
import { PlcConnectionImpl, createTransport, BUILTIN_DRIVERS } from "@zjarlin/plc4x-ts/backend"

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
const sample = await connection.read("line1.speed")
await connection.close()
```

单测里用 `tests/fake-transport.ts` 的 `FakeTransport` 替换 `transport`，
不需要开 socket，也不需要真设备。

这一层**绕过了 URI 解析**，协议参数（S7 的 `rack`/`slot`、MC 的帧头五项）要在
`PlcConnectionImpl` 的 `protocolParams` 里自己给。除非是测试替身或极简脚本，否则用
`ctx.plc.connect(uri)` / `create(uri)`：参数校验、默认值、打码都在那条路上。

## 点表

`PlcTag` 是「业务身份 + 协议位置 + 解释规则」：

```ts
interface PlcTag {
  readonly id: string // 身份
  readonly address: string // 位置
  readonly dataType: PlcDataType
  readonly length?: number // 元素个数：数组长度 / 字符串字节数 / 位个数，默认 1
  readonly dataFormat?: "ABCD" | "BADC" | "CDAB" | "DCBA"
  readonly scale?: number // 工程值 = 原始值 * scale + bias
  readonly bias?: number
  readonly unit?: string
  readonly stringReverse?: boolean
  readonly access?: "read" | "write" | "readwrite" // 默认 read
  readonly description?: string
  readonly metadata?: Readonly<Record<string, unknown>>
}
```

三条必须守住的纪律：

1. **`address` 是位置，`id` 是身份，两者不能互相顶替**。`read("line1.speed")` 查的是点表里的
   `id`；`read({ address: "40001", dataType: "uint16" })` 才是按地址临时读。历史、告警、
   工单都只认 `id`，把它换成地址会在设备换型时全线断链。
2. **写点位必须显式声明 `access: "write" | "readwrite"`**。默认是 `read`，往只读点位写会抛
   `INVALID_VALUE`，不会「因为地址存在」就放行。
3. **`length` 必须是正整数**。`length: 0` 或 `"8"` 一律抛 `INVALID_VALUE`，不会静默当成 1 ——
   静默变 1 会让读回来的值少一截、质量仍是 `good`，这种错在现场极难发现。

## 样本语义

```ts
interface PlcSample<T> {
  readonly tagId?: string // 按地址临时读时为 undefined
  readonly address: string // 地址原文，告警对回点表用
  readonly dataType: PlcDataType
  readonly value: T | undefined // 失败时 undefined，绝不填 0 / false 冒充
  readonly quality: "good" | "uncertain" | "bad"
  readonly timestamp: string // 本端拿到该值的时刻（ISO 8601）
  readonly sourceTimestamp?: string // 设备时间，目前所有驱动都不给
  readonly error?: PlcErrorInfo // 质量非 good 时必有
}
```

- **设备失败不抛异常，返回 `bad` 样本**：连不上、超时、协议错、设备明确拒绝（Modbus 异常码、
  S7 错误类、FINS 结束码）都属于这一类，`value` 为 `undefined`，`error.code` 说明原因。
  **已经 `close()` 之后的 `read` / `write` / `readMany` 同样走这条**：返回 `quality: "bad"`、
  `error.code === "CLOSED"` 的样本，不会抛异常（连接关闭是「没有可用会话」的一种，按设备侧失败处理）。
- **只有用法错误才抛 `PlcError`**：未知 tag（`NOT_FOUND`）、地址语法错（`INVALID_ADDRESS`）、
  写只读点位或写值类型/范围不符（`INVALID_VALUE`）、单次写超单帧上限（`UNSUPPORTED_OPERATION`）、
  未知协议（`UNSUPPORTED_OPERATION`），以及 `connect()` 一个已 `close()` 的连接（`CLOSED`）。
  `connect()` 建链失败同样直接抛 `CONNECT_FAILED`，不会返回样本。
- 判断可用性统一用 `isGood(sample)`（= `quality === "good" && value !== undefined`，从
  `@zjarlin/plc4x-ts/shared` 导入），不要自己拼判断，也不要把 `0`/`false` 当成失败信号。
- `readMany()` 顺序与入参一致，**逐点独立成败**；它是逐条串行下发，不是一条报文批量读。
- **连接是惰性建立的**：`create()` / `connect()` 只负责装配与握手，处于 `idle` 的连接上直接
  `read` 也会先补一次建链（`ensureSession()` 内部调 `connect()`），所以「没显式 connect 就以为读不到」
  是错的。`NOT_CONNECTED` 只出现在「**已经**断链且 `reconnect: false`」这一态，
  区分方式：`idle` 会自动建链，`degraded` 才会报 `NOT_CONNECTED`，`closed` 报 `CLOSED`。

## 错误码

`PlcError.code` 取自 `PLC_ERROR_CODES`，一共 13 个，判据是「调用方是否需要按类型分支」：

| 码                      | 含义                                                      | 调用方该怎么做                                           |
| ----------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| `INVALID_ADDRESS`       | 地址文本非法：语法错、越界、不支持的区                    | 改点表，重试无用                                         |
| `UNSUPPORTED_ADDRESS`   | 驱动能读，但这条地址组合不支持（如 GE 的 `R` 区不能位读） | 换 `dataType` 或换区，重试无用                           |
| `INVALID_VALUE`         | 写入值类型/范围不符，或点位声明为只读                     | 改调用方或改点表，重试无用                               |
| `UNSUPPORTED_OPERATION` | 驱动不支持该操作（如只读驱动的 `write`、单帧超限的写）    | 拆小、换驱动，重试无用                                   |
| `CONNECT_FAILED`        | 建链失败：拒绝、DNS 失败、无路由、握手被拒                | 查网络与设备状态；`connect()` 会直接抛                   |
| `CONNECTION_LOST`       | 已建立的链路被对端关闭或本端重置                          | 通常会因 `reconnect` 自动重连一次，否则重建连接          |
| `NOT_CONNECTED`         | 当前没有可用会话                                          | 检查 `reconnect: false` 是否关掉了自动重连               |
| `TIMEOUT`               | 单次往返超时                                              | 可重试；持续超时多半是站号/地址错或设备忙                |
| `PROTOCOL_ERROR`        | 报文不合法：长度不足、事务号/消息号不匹配、响应类型非法   | 记录日志排查设备固件；盲目重试可能放大问题               |
| `DEVICE_ERROR`          | 设备明确拒绝：Modbus 异常码、S7 错误类、FINS 结束码       | 按 `detail` 里的码查手册，重试无用                       |
| `NOT_FOUND`             | 地址语法对但对象不存在；库内也用于「未注册的点位 id」     | 补点表或补注册                                           |
| `CLOSED`                | 连接已被 `close()`                                        | 重建连接；`read`/`write` 返回 bad 样本，`connect()` 会抛 |
| `INTERNAL`              | 库内兜底（`toPlcError` 的默认落点）                       | 当 bug 报，带上 `detail`                                 |

`PlcError` 可序列化：`toInfo()` / `toJSON()` 得到 `{ code, message, detail? }`，
样本里带的就是这个结构而不是 `Error` 实例。`isTransportLoss(error)` 判断「链路断了、需要重连」。

## 协议与传输

下表由 `backend/drivers/*.ts` 的实际注册项导出（26 个），不是设计稿。
「单帧上限」是驱动 `capabilities.maxBytesPerRequest`，连接层按它切段。

| protocol                | 传输 | 默认端口 | 默认字节序 | 单帧上限            | 连接参数（URI query）                    | 说明                                |
| ----------------------- | ---- | -------- | ---------- | ------------------- | ---------------------------------------- | ----------------------------------- |
| `modbus-tcp`            | TCP  | 502      | CDAB       | 240 B（120 寄存器） | `unit-id`                                | MBAP 帧                             |
| `modbus-udp`            | UDP  | 502      | CDAB       | 240 B               | `unit-id`                                | MBAP 帧                             |
| `modbus-rtu`            | 串口 | —        | CDAB       | 240 B               | `unit-id`、`baud-rate`、`data-bits`、`stop-bits`、`parity` | RTU 帧 + CRC16 |
| `modbus-rtu-over-tcp`   | TCP  | 502      | CDAB       | 240 B               | `unit-id`                                | TCP 上跑 RTU 帧                     |
| `modbus-ascii`          | 串口 | —        | CDAB       | 240 B               | 同 `modbus-rtu`                          | ASCII 帧 + LRC                      |
| `modbus-ascii-over-tcp` | TCP  | 502      | CDAB       | 240 B               | `unit-id`                                | TCP 上跑 ASCII 帧                   |
| `siemens-s7-200smart`   | TCP  | 102      | ABCD       | 222 B               | `rack`、`slot`、`model`、`pdu-size`      | S7comm / ISO-on-TCP；`model` 选 S200Smart（缺省）/ S1200 / S1500 / S300 / S400 |
| `melsec-mc-tcp`         | TCP  | 6000     | CDAB       | 960 B（480 字）     | `station`、`network-no`、`pc-no`、`module-io`、`module-station`、`monitor-timer` | MC 3E 二进制 |
| `melsec-mc-udp`         | UDP  | 6000     | CDAB       | 960 B               | 同上                                     | MC 3E 二进制                        |
| `melsec-mc-ascii-tcp`   | TCP  | 6000     | CDAB       | 960 B               | 同上                                     | MC 3E ASCII                         |
| `melsec-mc-ascii-udp`   | UDP  | 6000     | CDAB       | 960 B               | 同上                                     | MC 3E ASCII                         |
| `omron-fins-tcp`        | TCP  | 9600     | CDAB       | 960 B（480 字）     | `station`、`client-node`、`unit-number`、`network-no` | FINS/TCP，含节点地址握手 |
| `omron-fins-udp`        | UDP  | 9600     | CDAB       | 960 B               | 同上                                     | FINS/UDP                            |
| `ge-srtp`               | TCP  | 18245    | DCBA       | 1024 B              | —（无协议参数）                          | GE SRTP（CCM）                      |
| `mewtocol`              | TCP  | 2049     | DCBA       | 54 B（27 字）       | `station`                                | Panasonic MEWTOCOL-COM；字区低字节/低字先发，接点支持 X/Y/R/T/C/L |
| `bacnet`                | UDP  | 47808    | ABCD       | 8 B                 | —（无协议参数）                          | BACnet/IP ReadProperty / WriteProperty，对象属性寻址 |
| `mtsics`                | TCP  | 1701     | DCBA       | 64 B                | —（无协议参数）                          | Mettler-Toledo MT-SICS 行命令；`net` / `stable` / `tare` / `zero` |
| `ab-eth`                | TCP  | 44818    | DCBA       | 8 B                 | —（无协议参数）                          | EtherNet/IP CIP：RegisterSession + Unconnected Read/Write Tag |
| `fanuc`                 | TCP  | 8193     | DCBA       | 64 B                | —（无协议参数）                          | FANUC FOCAS DBP 只读：状态、程序、转速/进给、坐标、参数、刀具 |
| `dlt645`                | 串口 | —        | ABCD       | 200 B               | `meter-address`、`level-2-password`、`operator-code`、`control-layout`、`control-codes` | DL/T 645-2007；表号可逐点 `s=…;` 覆盖 |
| `dlt645-over-tcp`       | TCP  | 502      | ABCD       | 200 B               | 同 `dlt645`                              | DL/T 645 串口服务器透传             |
| `cjt188`                | 串口 | —        | ABCD       | 100 B               | `meter-address`、`meter-type`、`wakeup-bytes` | CJ/T 188 只读：DI + 表号             |
| `cjt188-over-tcp`       | TCP  | 37121    | ABCD       | 100 B               | 同 `cjt188`                              | CJ/T 188 采集终端透传               |
| `can-tcp`               | TCP  | 502      | ABCD       | 8 B                 | `can-id`                                 | CAN 2.0A/B 原始帧透传：`0x123` / `0x123.x2.5` / `0x123#0102` |
| `can-udp`               | UDP  | 502      | ABCD       | 8 B                 | 同 `can-tcp`                             | 同线上帧，走 UDP                    |
| `can`                   | 串口 | —        | ABCD       | 8 B                 | 同 `can-tcp`                             | 同线上帧，走串口                    |

所有驱动另外都接受连接级通用参数 `zero-based`（地址零基，默认 `true`）与 `byte-order`
（默认字节序，别名 `format` / `default-payload-byte-order`，接受 `ABCD` / `BADC` / `CDAB` / `DCBA`
以及 Kotlin 的 `BIG_ENDIAN` 等写法），以及传输级 `connect-timeout-ms` / `request-timeout-ms` /
`reconnect`。每个驱动实际接受哪些键由它自己的 `connectionParameters` 声明，`parsePlcUri()` 的报错
`detail.accepted` 列的就是这份清单（`transportParametersOf()` 与 `CONNECTION_PARAMETERS` 也在其中）。

**例外：有些协议把这两项钉死了，界面不该给下拉。** 例如 `siemens-s7-200smart`、`bacnet`、
`mtsics`、`ab-eth`、`fanuc` 以及表计协议都声明了 `connectionParameterExclusions: ["zero-based",
"byte-order"]` —— 它们的地址基数与线上字节序由协议固定，改下拉不会让报文跟着变。URI 侧仍然照旧
接受这两个键（老连接串不会因为这次收敛读不出来），受影响的是**界面目录**
（`PlcDriverDescriptor.connectionParameterExclusions` → `iot-driver` 的 `optionsOf()` 把它们从
「通用参数」块里剔掉）：表单上不出现，就不会让人以为能改。新增协议时如果地址语义是固定的，
就在驱动上声明同样的排除，不要在前端按协议名再列一张表。

### 协议族：界面上的「族 → 系列」两级

26 个协议里有多组只差一个传输后缀（`modbus-rtu` / `modbus-rtu-over-tcp`、
`modbus-ascii` / `modbus-ascii-over-tcp`、`melsec-mc-tcp` / `melsec-mc-ascii-tcp` …）。
平铺成一张下拉时，选错档位的症状不是报错，而是「连不上 / 握手协商失败 / 读到错位数据」，
所以界面按**协议族 → 系列**两级选择。族表住在本包的 `shared/protocol-families.ts`：

| 族 id | 标题 | 成员 |
| --- | --- | --- |
| `modbus` | Modbus | `modbus-tcp` / `-udp` / `-rtu` / `-rtu-over-tcp` / `-ascii` / `-ascii-over-tcp` |
| `siemens` | Siemens S7 | `siemens-s7-200smart`（机型由连接参数 `model` 选） |
| `melsec` | Mitsubishi MC | `melsec-mc-{tcp,udp}`（3E binary）、`melsec-mc-ascii-{tcp,udp}`（3E ASCII） |
| `omron` | Omron FINS | `omron-fins-tcp`、`omron-fins-udp` |
| `ge` | GE SRTP | `ge-srtp` |
| `mewtocol` | Panasonic MEWTOCOL | `mewtocol`（COM · TCP） |
| `bacnet` | BACnet/IP | `bacnet`（UDP） |
| `mtsics` | Mettler-Toledo MT-SICS | `mtsics`（TCP） |
| `ab` | Rockwell EtherNet/IP | `ab-eth`（CIP · TCP） |
| `fanuc` | FANUC FOCAS / DBP | `fanuc`（CNC status · TCP） |
| `dlt645` | DL/T 645 电能表 | `dlt645`（RS-485）、`dlt645-over-tcp`（透传） |
| `cjt188` | CJ/T 188 水表 / 热量表 | `cjt188`（RS-485）、`cjt188-over-tcp`（透传） |

- `PLC_PROTOCOL_FAMILIES` 只回答「谁和谁同一族、界面先列谁」，**不是第二份协议清单**：
  协议是否存在仍由 `PLC_PROTOCOLS` 回答，两者闭合由 `tests/protocol-families.test.ts` 钉住
  （少一个成员＝这个协议在界面上根本选不到）。
- `series` 是第二列的**显示名**，不是协议名：S7 那一行写
  「S7-200 SMART / 1200 / 1500 / 300 / 400」，因为驱动内部按连接参数 `model`
  （或逐点 `model=…;` 前缀）解释 PDU 与字符串头。落库、拼 URI、查驱动永远只认 `protocol`。
- 归一只有 `normalizeProtocolName()` 一份：`protocolFamilyOf("plc4x:s7")`、`"S7-200SMART"`、
  `"melsec"` 都能落回族与系列，页面不要再写别名表。
- `groupByProtocolFamily(items, identify, { otherLabel })` 给页面做投影：族顺序固定、空族丢弃、
  **族内成员按族表顺序重排**（驱动目录是按 `code` 字母序的，照搬会把 ASCII 排到 TCP 前）、
  未登记协议（MQTT / OPC UA / Kotlin 遗留）收进末组；**不按协议名去重** —— 同一协议的新旧
  两个实现都要能在界面上选到，去重由调用方按自己的业务判据决定。

新增一个内置协议时**必须**同时在族表里加一条，否则上面那条用例会红。这条约束是刻意的：
族表漏登记的后果不是报错，而是「驱动装上了、界面上找不到」。

URI 示例（串口是「没有 authority」的三斜杠；Windows 设备名也可以写在 authority 位）：

```
modbus-tcp://10.0.0.5:502?unit-id=1
siemens-s7-200smart://10.0.0.5:102?rack=0&slot=1&model=S1200
melsec-mc-tcp://10.0.0.5:6000?network-no=0&pc-no=0xFF&station=1
omron-fins-tcp://10.0.0.5:9600?station=1&client-node=10
ge-srtp://10.0.0.5:18245
mewtocol://10.0.0.5:2049?station=1
bacnet://10.0.0.5:47808
mtsics://10.0.0.5:1701
ab-eth://10.0.0.5:44818
fanuc://10.0.0.5:8193
modbus-rtu:///dev/ttyUSB0?baud-rate=9600&parity=even&unit-id=1
modbus-rtu://COM3?baud-rate=19200          # Windows：`///COM3` 等价
```

- 每个驱动都显式声明 `read` / `write` / `bitRead` / `bitWrite` 四项能力；FANUC、CJ/T 188 等只读驱动把写能力置为 `false`；
  驱动内部仍会按区拒掉不合法的组合（例：GE 的 `R` / `AI` / `AQ` 只能按字访问）。
- 默认端口只是「不填 `port` 时的取值」，串口驱动没有默认端口。
- 单帧上限是**手册/经验值**：S7 的 222 B 取的是老 CPU（300/200 Smart）PDU 240 减报文头的保守值，
  尽管握手时按机型请求了更大的 PDU —— 现场常有一柜子混装，声明大了会在 300 上整段读失败。
- 走串口（`transportKind: "serial"`）的内置驱动是 `modbus-rtu`、`modbus-ascii`、`dlt645` 与
  `cjt188`；其余现场总线 / TCP 透传形态使用 TCP/UDP。串口形态需要可选依赖 `serialport`。

### 站号（`unit-id`）的合法区间由**帧格式**决定

`unit-id` 是 Modbus 的站号 / 单元号，它的区间不是「协议一个值」，而是**帧格式一个值**：

| 帧格式 | 协议 | 区间 | 依据 |
| --- | --- | --- | --- |
| MBAP | `modbus-tcp`、`modbus-udp` | `0..255` | unit identifier 是整字节，网关后端设备编号就是一字节 |
| RTU / ASCII | `modbus-rtu`、`modbus-rtu-over-tcp`、`modbus-ascii`、`modbus-ascii-over-tcp` | `0..247` | 0 = 广播；1..247 单个从站；248..255 保留 |

判据**不是「传输是不是 TCP」**：`modbus-rtu-over-tcp` 走 TCP 但用 RTU 帧，区间按 RTU 算。
唯一的实现在 `shared/modbus.ts`：

```ts
modbusStationRange("modbus-tcp")            // { min: 0, max: 255 }
modbusStationRange("modbus-rtu-over-tcp")   // { min: 0, max: 247 }
modbusFramingOf("modbus-udp")               // "mbap"
```

它同时被驱动声明（`connectionParameters` 的 `min` / `max`）与浏览器侧的表单/点位编辑器消费，
所以「界面上能填多少」与「`parsePlcUri()` 接受多少」是同一个答案。

点位的 `s=N;` 前缀**不受此表限制**（只校验整数）：现场占用保留地址的非标设备仍可按点位点名。

### 串行帧的数据位

同一类「帧格式决定取值」的还有数据位：RTU 帧按 8 位定长，ASCII 帧允许 7 位。
`transportParametersOf("serial")` 声明四档（5/6/7/8，串口层都能打开），
而 **Modbus 上哪几档合法**由帧格式回答：

```ts
MODBUS_SERIAL_DATA_BITS                       // { rtu: ["8"], ascii: ["7", "8"] }
modbusSerialDataBitsOf("modbus-rtu")           // ["8"]
modbusSerialDataBitsOf("modbus-ascii-over-tcp")// ["7", "8"]
modbusSerialDataBitsOf("modbus-tcp")           // undefined（不是串行帧）
```

平台目录（`iot-driver` 的 `optionsOf()`）据此收窄 `data-bits` 的 `enums`，页面只渲染契约给的取值域；
`parsePlcUri()` 仍按串口层声明的四档放行 —— 存量连接里写了 5 位也不会在升级后被拒。

### 传输参数里的 `link`：接线方式 vs 链路上的行为

`transportParametersOf("serial")` 的七项里只有四项描述**物理链路怎么接**（波特率 / 数据位 /
停止位 / 校验位），它们标 `link: true`；建链超时 / 往返超时 / 断链重连对哪种传输都一样，
不标。

界面据此把串口设备名与这四项放在同一格「串口链路」，超时与重连留在「传输参数」——
与 TCP/UDP 连接**同一个位置**。若判据写成 `transport === "serial"`，串口连接会把超时
挪进「串口链路」，于是同一个「建链超时」在 TCP 表单里在「传输参数」、在串口表单里在
「串口链路」：现场每找一次就浪费一次时间，而两处都对、只是位置不同，最难查。

### 十六进制参数在 URI 里写 `0x`

三菱的 `pc-no` / `module-io` / `monitor-timer` 是 `kind: "hex"`：`coerceParameter()` 按
`parseInt(text, 16)` 读。因此**格式化必须回到十六进制**，否则「本包写出的串」被自己的解析器
读回时是另一个数（`parseInt("255", 16) === 597`），日志与回显跟生效值悄悄分叉。

`formatPlcUri()` 通过可选的 `specs` 知道哪些键是 hex：

```ts
formatPlcUri({
  driver: "melsec-mc-tcp", host: "10.0.0.5", port: 6000,
  protocolParams: { "pc-no": 0xff },
  specs: driverOf("melsec-mc-tcp").connectionParameters,   // ← 不传就按十进制写
})
// → "melsec-mc-tcp://10.0.0.5:6000?pc-no=0xff"
```

扁平的 `connect({ driver, protocolParams })` 入口自己会带上 `driver.connectionParameters`，
所以 `connection.uri` 一律是往返一致的那种形状；直接调 `formatPlcUri()` 的调用方需要自己传。

## 字节序

记法沿用上游：字母表示值内**字节的物理顺序**，A 是最先出现在报文里的那个字节。
读取语义固定为「**先按 `dataFormat` 重排成小端序列，再按小端读**」，与上游 `ByteTransform.order()`
逐分支等价，所以 `ABCD` = 大端，`DCBA` = 小端，两字节时 `ABCD` 与 `CDAB` 等价（都只交换一半）。

| 协议族     | 默认   | 依据                                                                |
| ---------- | ------ | ------------------------------------------------------------------- |
| Modbus     | `CDAB` | 寄存器内高字节在前、双寄存器低字在前                                |
| Siemens S7 | `ABCD` | 线上恒为大端、字不交换（上游 `new ByteTransform(DataFormat.ABCD)`） |
| Melsec MC  | `CDAB` | 字内高字节在前、双字低字在前                                        |
| Omron FINS | `CDAB` | 上游 `new ByteTransform(DataFormat.CDAB)`                           |
| GE SRTP    | `DCBA` | 上游 `new ByteTransform(DataFormat.DCBA)`，即线上小端               |

取值优先级：点位 `dataFormat` > 地址里的 `format=…`（Modbus 前缀）> 连接级 `dataFormat` >
驱动默认。**现场若发现双字顺序相反，就在点位或连接上显式写 `dataFormat`**，不要去改驱动默认值
（那会把所有同族点位一起改坏）。

## 地址写法

**Modbus**（手册写法与显式写法都支持，前缀按 `key=value;` 逐个剥、可任意顺序）

| 写法                          | 解析结果                                                            |
| ----------------------------- | ------------------------------------------------------------------- |
| `40001`                       | `holding`，偏移 0（手册一基，内部已减）                             |
| `30005`                       | `input`，偏移 4                                                     |
| `10001`                       | `discrete`，偏移 0                                                  |
| `1`                           | 按默认功能码（3）落到 `holding`，零基，偏移 1                       |
| `holding:0` / `coil:5`        | 显式区名，零基                                                      |
| `40001.3`                     | 保持寄存器 0 的 bit3（寄存器内位，0..15）                           |
| `s=2;x=3;format=DCBA;40001.0` | 站号 2、功能码 3、字节序 DCBA、**偏移 40001** 的 bit0（见下方警告） |
| `s=2;format=DCBA;40001.0`     | 站号 2、字节序 DCBA、保持寄存器 0 的 bit0（偏移被减成 0）           |

前缀：`s=` 站号、`x=` 读功能码、`w=` 写功能码、`format=` 字节序；支持功能码
`1/2/3/4/5/6/15/16/22`。区用名字（`coil/discrete/input/holding`）而不是「3 区/4 区」——
后者的口径在不同厂家手册里是反的。

**⚠️ 一个真实的坑（沿用上游语义）**：一旦写了 `x=`，后面的数字就按**设备侧原值**解释、
不再套「手册段换算」，所以 `x=3;40001` 的偏移是 **40001**，不是 0；`x=1;40001` 更是
「按功能码 1（线圈）读第 40001 个位」。要手册写法就**不要**写 `x=`。
两者混写在点表里是最常见的「读了一块看起来合理但完全错位的数据」的原因。

**Siemens S7**（大小写不敏感；`DBB/DBW/DBD/DBX` 只是可读性后缀，都落到「起始字节 + 位号」）

| 写法                                                      | 含义                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------- |
| `DB1.DBW10`                                               | DB1 的第 10 字节起（宽度由 `dataType` 决定，不是由 `W` 决定） |
| `DB1.DBX10.3`                                             | DB1 第 10 字节 bit3                                           |
| `M10.0` / `I0.0` / `Q0.0`                                 | 位区，位号 0..7                                               |
| `V100` / `SM0.0` / `AI0` / `AQ0` / `T1` / `C1` / `PIW256` | 其它区                                                        |
| `model=S1500;DB1.DBW0`                                    | 覆盖机型（未知机型直接报错，不静默按默认走）                  |

**Melsec MC**（`[station=N;]设备名 + 编号`；`X/Y/B/W` 等按十六进制解析，其余十进制）

| 写法             | 含义                                |
| ---------------- | ----------------------------------- |
| `D100`           | 数据寄存器 100                      |
| `M0`             | 内部继电器 0（位设备）              |
| `X1F`            | 输入 0x1F（十六进制）               |
| `ZR512`          | 文件寄存器 512                      |
| `station=2;D100` | 站号 2 的 D100（也接受 `s=2;D100`） |

支持区：`M X Y SM S L F V B SB DX DY D SD W SW R Z ZR TN TS TC SS SC SN CN CS CC`；
字设备（如 `D`）没有位，用 `dataType: "bool"` 读字设备会抛 `UNSUPPORTED_ADDRESS`。

**GE SRTP**（区名 + 十进制编号，编号 **PLC 侧 1 起**，范围 1..65536）

| 写法                                    | 含义                                                        |
| --------------------------------------- | ----------------------------------------------------------- |
| `R1`                                    | 第一个寄存器（报文里是 0）                                  |
| `I1` / `Q1` / `M1` / `T1` / `S1` / `G1` | 位区，位读与字节读用不同数据码                              |
| `AI5` / `AQ5`                           | 模拟量输入/输出，只能按字访问，位读抛 `UNSUPPORTED_ADDRESS` |
| `SA1` / `SB1` / `SC1`                   | 特殊区                                                      |

**Omron FINS**（区名 + 字地址 `[.位号]`，位号 0..15）

| 写法                               | 含义                                  |
| ---------------------------------- | ------------------------------------- |
| `D100`                             | DM 区字 100                           |
| `D100.3`                           | DM 区字 100 的 bit3                   |
| `CIO10` / `C10`                    | CIO 区（`C` 是别名）                  |
| `W1.5` / `H100` / `A100` / `EM200` | 工作区 / 保持区 / 辅助区 / 扩展存储区 |
| `TIM10`                            | 定时器（`TIM` → `T`）                 |

别名：`C→CIO`、`WR→W`、`HR→H`、`AR→A`、`DM→D`、`E→EM`、`TIM→T`。
目标节点号走连接级 `station`（FINS 的 DA1），**不写进地址文本** —— 换一台 PLC 只改连接配置。

## 平台 PLC4X 地址 → 驱动地址

平台（组态、点表编辑器、Kotlin 时期存量数据）存的地址是 **Apache PLC4X 语法**，
驱动认的是本包的零基写法。两套记法的换算**由本包负责**（`shared/plc4x-address.ts`）：

```ts
import { convertPlc4xAddress, plc4xPointTag } from "@zjarlin/plc4x-ts/shared"

convertPlc4xAddress("holding-register:419:REAL{unit-id: 7, byte-order: 'LITTLE_ENDIAN'}", "modbus-tcp")
// → { address: "s=7;format=DCBA;holding:418", dataType: "float", length: 1, dataFormat: "DCBA" }

convertPlc4xAddress("%DB1.DBW0:INT", "siemens-s7-200smart")
// → { address: "DB1.0", dataType: "int16", length: 1 }

plc4xPointTag({ id: "read:flow", address: "holding-register:1:INT", protocol: "modbus-tcp" })
// → PlcTag{ id: "read:flow", address: "holding:0", dataType: "int16", access: "readwrite" }
```

为什么这段换算必须住在库里而不是业务包里：规则（区名、一基/零基、位打包、数据类型别名、
字节序记法）**只由协议知识决定**，与租户、设备、采集计划无关；放在业务包里，任何别的
采集入口（试用页、网关、外部 SDK）都得复制一份，而两份副本漂移的症状是「同一个地址在
两条链路上读出来不是一个值」——没有任何报错。

三条纪律：

1. **协议名必须是规范名**（`siemens-s7-200smart` 而不是 `s7`）。平台写法归一是
   `normalizeProtocolName()` 的职责，这里不猜第二遍。
2. **方向要显式给**（`"read"` / `"write"`）。输入区与离散输入读得到、写不了，
   换算在写入方向要直接拒绝，而不是等到设备返回异常码。
3. **`id` 由调用方带方向**（`read:<key>` / `write:<key>`）。同一台设备的读写地址可能不同，
   同一个连接上两套 tag 不能同名，否则后注册的会把先注册的覆盖掉。

`PLC_PROTOCOLS` 是内置协议清单的**唯一一份**：`BUILTIN_DRIVERS`、平台驱动目录、
地址换算三处都从它取，`tests/plc4x-address.test.ts` 断言清单与注册表一条不多一条不少。

## 工程换算与统一读数

平台点位的工程换算 `EU = q·raw² + scale·raw + offset` 也在本包
（`shared/engineering.ts`、`shared/reading.ts`）：

| 函数 | 用途 |
| --- | --- |
| `engineeringOf(point)` | 系数归一；非有限值按缺省处理（`NaN` 的 `scale` 不能让整条点位变成常数 offset） |
| `applyEngineering(raw, point)` | 读侧换算；非数值原样返回（换算对布尔/字符串没有定义）；JSON 保真数字按十进制有理数精确换算，结果仍不安全时继续携带数字原文 |
| `removeEngineering(value, point)` | 写侧逆运算；**二次项不可逆**、`scale === 0` 一律拒绝（推错一支就是把设备设到另一个值） |
| `readingOfSample(sample, point)` | `PlcSample` → `PlcReading`（值/原始值/质量码/设备时间/错误，失败时值恒为 `null`） |
| `readingWithEngineering(reading, point)` | 订阅型协议读数（`DeviceReading` 同口径）→ 同一套门控与换算：**质量非 `OK` 置空、`OK` 才换算** |

`PlcTag.scale/bias` 是**协议封装自带的线性换算**（连接层读写时生效），与上面的
`q/scale/offset` 是两层，不能混做一次 —— 所以 `plc4xPointTag()` 刻意不把工程系数塞进 tag。
`tests/engineering.test.ts` 与 `tests/plc4x-address.test.ts` 钉住这两层各自的行为。

## 协议词汇表（类型名 / 存储区 / 显示口径）

点位编辑器和驱动目录要回答的几个问题，答案也只在库里各有一份。它们都是**协议事实**，
不是界面措辞，所以业务侧只渲染、不维护：

| 表 | 位置 | 回答什么 |
| --- | --- | --- |
| 类型名 | `shared/types.ts` 的 `PLC_DATA_TYPE_SPECS` | `FLOAT32` / `INT16` / `BOOLEAN` 分别是几字节、解成什么内部类型；`WSTRING` 为何必须拒 |
| 类型下拉 | `PLC_NUMERIC_TYPE_NAMES` / `PLC_TEXT_TYPE_NAMES` | 新建点位时该给哪几个选项（别名不进下拉，但要能被地址解析认出来） |
| Modbus 存储区 | `shared/modbus.ts` 的 `MODBUS_AREA_SPECS` | 四个区的中文标题、是不是位区、能不能写、传统引用号起点，以及**驱动短名与读功能码**（`MODBUS_DRIVER_AREAS`） |
| Modbus 区名归一 | `modbusAreaNameOf()` / `modbusDriverAreaOf()` | 平台规范名、驱动短名、手册数字段（`0/1/3/4`）三者互转 —— 换算与驱动解析都从这里取 |
| Modbus 显示口径 | `modbusReferenceOf()` / `modbusOffsetOf()` | `pdu0`（零基）/ `pdu1`（一基）/ `modicon`（`40001`）之间怎么换算（**存库永远是 pdu0**） |
| 字节序 | `shared/byte-order.ts` 的 `PLC_DATA_FORMAT_NAMES` / `dataFormatLabelOf()` | `BIG_ENDIAN` 与 `ABCD` 两套记法的对应关系与中文标题（连接下拉、点位下拉、能力清单共用） |
| S7 点位区 | `shared/plc-point-areas.ts` 的 `S7_AREA_SPECS` / `S7_ADDRESS_LIMITS` | 哪些区可选、DB 要不要块号、偏移与块号的上界 |
| 三族设备区 | `shared/plc-areas.ts` 的 `PLC_DEVICE_AREAS` | 三菱/欧姆龙/GE 的区名、位设备/字设备、十六进制编号、别名归一、设备号区间（`PLC_AREA_LIMITS`） |

```ts
import { modbusReferenceOf, plcDataTypeSpec, plcTypeBytes } from "@zjarlin/plc4x-ts/shared"

plcDataTypeSpec("float32")?.type   // → "float"
plcTypeBytes("LREAL")              // → 8
modbusReferenceOf(0, "holding-register", "modicon") // → 40001（只用于显示）
```

判据：业务包里出现 `['BOOL', 'INT', …]`、`['coil', 'holding-register', …]`、`40001`
这类**清单**就是缺陷。单个字面量做分支判断没关系（比如「`modbus-strict` 只收 16 位」），
那一条是平台专属驱动的限制，不是 Modbus 协议事实。

## 传输与依赖

- TCP / UDP 内置（`node:net` / `node:dgram`），无需额外依赖。
- 串口通过**可选依赖** `serialport`：`open()` 时才 `await import("serialport")`，
  没装只在真正用串口时报 `CONNECT_FAILED`（消息里给出安装命令），不影响其它协议的加载。
  本包**不把 `serialport` 写进 `dependencies` / `peerDependencies`**：一旦声明，`bun run install`
  就会连它的原生绑定（`@serialport/bindings-cpp`）一起装，而 `--ignore-scripts` 下绑定不编译、
  无串口的 CI 只是在为一个用不到的能力付代价。真正需要串口的宿主自己 `bun add serialport`，
  类型由本包内的最小声明 `backend/serialport.d.ts` 提供，不需要 `@types/serialport`。
- 浏览器本机串口（Web Serial）：`@zjarlin/plc4x-ts/web` 提供 `WebSerialTransport`
  （实现同一个 `PlcTransport`，用 `navigator.serial` 的读写流）和 `createWebSerialConnection()`，
  驱动/帧解析与后端同一份代码。`webSerialSupported()` / `listGrantedWebSerialPorts()` /
  `requestWebSerialPort()` 只返回本站点已授权端口或弹原生选口窗口（需用户手势、HTTPS 或 localhost）。
- 列串口：`listSerialPorts()`（包入口导出，或 `ctx.plc.listSerialPorts()`）直接调
  同一可选依赖的 `SerialPort.list()`（Windows / macOS 的原生枚举，不自己读 `/dev` 或扫注册表），
  返回 `SerialPortInfo{ path, manufacturer?, serialNumber?, pnpId?, locationId?, productId?, vendorId? }`；
  空字段整个键不出现。没装 `serialport` 时报 `UNSUPPORTED_OPERATION`（消息里给出安装命令）。
- 驱动**不自己建 socket**：一律用 `context.transport`（`open/close/transact/send/onLoss`），
  所以同一份协议代码能跑 TCP、UDP、串口和测试假传输。
- 一条连接上的所有往返串行（`AsyncLock`）：PLC 的一问一答不允许并发，并发会让事务号串台。
- 依赖：`@deepseek-ai/cordis`（服务与插件生命周期）、`zod`（配置与点表校验）。串口另装 `serialport`，SSH 跳板机另装 `ssh2`。
  日志是**本包自己的函数端口**（`PlcLogger`，四档 + 消息 + 结构化明细），不依赖任何日志库：
  宿主用自己的 logger 适配一次即可（`plc.onLog = (level, message, detail) => …`）。

## 现场排障

三个工具都在 `@zjarlin/plc4x-ts/debug`，都不改协议代码：

```ts
import { createTransport } from "@zjarlin/plc4x-ts/backend"
import { hexDump, probeTcp, TraceTransport } from "@zjarlin/plc4x-ts/debug"

// 1. 先确认端口通不通（只建链、不发字节，不会让 PLC 报警）
const probe = await probeTcp({ host: "10.0.0.5", port: 502, timeoutMs: 2_000 })
console.log(probe.reachable, probe.latencyMs, probe.error?.message)

// 2. 再抓线上原始字节：把它包在真实传输外面，其余代码一行不改
const transport = new TraceTransport(
  createTransport({ kind: "tcp", host: "10.0.0.5", port: 502 }),
  {
    limit: 256,
    onEntry: (entry) => console.log(entry.seq, entry.direction, entry.bytes.length),
  },
)
// ……复现问题后
console.log(transport.dump())

// 3. 手上只有一段裸字节（串口抓包、日志里的 hex 文本）时单独转储
console.log(hexDump(Uint8Array.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x01, 0x03])))
```

`dump()` 的输出形如：

```text
#3 rx 11B
0000  00 01 00 00 00 06 01 03 02 00 2a                 |..........*|
```

（一行 Modbus TCP 读响应：`TID=0001`、`PROTO=0000`、`LEN=0006`、`UNIT=01`、`FN=03`、
`BYTECOUNT=02`、数据 `002a` = 42。ASCII 列里 `*` 就是 `0x2a`，其余是不可打印字节。）

排障要点：

- **`probeTcp` 不是 ping**：PLC 的 502/102/6000 端口不回 ICMP，ping 通不代表能连、
  ping 不通也可能连得上。这里量的是「这个 TCP 端口能不能建链」。
- **`TraceTransport` 记的是驱动拿到的原始缓冲**（不是已经剥掉协议头的载荷），
  所以协议头、事务号、长度字段都在里面；`entry.body` 才是解析后的载荷。
- `limit` 默认 512，超限丢最老的 —— 现场要抓的是「最近这一次失败」，不是完整历史。
  长连采集时不要把它常开当历史库用。
- 驱动本身不需要改动：`TraceTransport` 实现的是同一个 `PlcTransport` 接口
  （`kind` / `label` / `open` / `close` / `send` / `transact` / `onLoss`）。

## 限制与未验证项

**必须读这一段：**

1. **没有连接过任何真实 PLC 硬件做现场验证。上线前必须用真机跑一遍读、写、位读、异常响应
   四条路径。** 现有证据只有两类：
   - **模拟报文单测**（`tests/fake-transport.ts` 的假传输）：断言「发出的帧逐字节正确」
     与「响应能解回正确值」，证明的是代码与规范一致，**不证明某台具体设备会按规范应答**；
   - **本机回环 socket 的链路级验证**：`tests/transport.test.ts` 真开 TCP/UDP 服务端覆盖
     分段拼接、粘包、超时、对端关闭、协议错；`scripts/loopback-e2e.ts`（包内
     `e2e:loopback` 脚本，12 项断言）用本机 Modbus TCP 从站跑通 `TcpTransport` →
     `PlcConnectionImpl` → 惰性建链 → `read` / `readMany` / `close` / 关闭后读。
     这证明传输层与连接层在真 socket 上是通的，**与设备侧行为无关**。
2. `maxBytesPerRequest` 是手册/经验值（S7 222、Modbus 240、MC/FINS 960、GE 1024），
   不是从设备读出来的 PDU 协商结果。大点表首次联调要留意切段处是否有错位。
3. 字节序默认值沿用上游驱动的构造参数。现场若发现双字顺序相反，**在点位或连接上显式写
   `dataFormat`**；本包不改驱动默认值。
4. **未移植的能力**：上游的汇川、英威腾、台达、信捷（四家都是 Modbus 变体）都没有实现；
   MC 的「随机读」（一条报文读多个不连续地址）也没有做，需要多点近距离读取请自行按 `readMany`
   逐点下发。调试工具类 `PingTest` / `TcpClient` / `TcpServer` **同理未移植**：它们靠解析
   `ping` 的本地化文本（中文 Windows 是 GBK）判在线，而 PLC 的 502/102/6000 根本不回 ICMP，
   结论既不准又随系统语言漂移。替代品是 `@zjarlin/plc4x-ts/debug` 的 `probeTcp()`（真建一次 TCP
   连接、不发任何字节）、`TraceTransport`（记录线上原始字节）、`hexDump()`（十六进制转储）。
5. **旧的字符串方法 API 没有保留**：`ReadInt16` / `WriteFloat` / `ConnectServer` 一律不再提供，
   也**没有兼容层**（没有 `legacy.ts` 这类适配文件，`contract.ts` 的注释已同步删掉这句）。
   迁移时把「按方法名调用」改成「按点表 read/write」，不要指望自动适配。
6. `probeTcp()` 的**超时分支没有自动化覆盖**：本机装了 TUN 代理，会接住 `192.0.2.1` 与不存在的
   域名（实测返回 `reachable: true`），断言「不可达」只是在描述本机网络环境。用例只覆盖了确定性的
   「端口被拒」，超时分支要靠真机或关掉代理的环境手工验一次。
7. 连接级 `reconnect` 只在「读到链路类错误」后惰性重连**一次**，没有指数退避、
   没有后台心跳、没有断线事件回调（只有日志）。需要长连稳定性请在宿主侧做巡检。
8. `sourceTimestamp` 字段存在但**所有驱动都不填**：目前没有驱动解析设备时间。

## 与上游的差异

架构层面的改写：

- API 从 `ReadInt16(address)` / `WriteFloat(address, value)` 这类字符串方法，改成面向点表的
  `read(target)` / `write(target, value)` / `readMany(targets)`，统一返回
  `PlcSample`（值 + 质量 + ISO 时间戳 + 错误）。
- 分层：**传输只发字节**、**驱动只管帧**、**连接管语义**（数据类型、字节序、换算、质量、
  重连）。上游把这三层混在客户端类里，字节序在驱动里排一次、`DataFormat` 又是实例属性，
  很容易叠两次。
- 地址从字符串里「就地算偏移」改成结构化 `PlcAddress`：`area` / `db` / `station` / `offset` /
  `bit` / `zeroBased` / `options`，并保留 `raw` 原文用于回显与告警。
- 驱动注册表是**同名栈**（后注册者生效、退订只摘自己），不是单值覆盖，插件卸载不会复活旧驱动。
- 错误从 `OperateResult`（每次调用都返回成功/失败对象）改成：**设备/协议失败返回 `bad` 样本，
  用法错误抛 `PlcError`**，两者边界写死在 `contract.ts` 的注释里。

行为修正（每个驱动文件头都逐条写了原因）：

- **Modbus**：上游解析了 `40001.3` 的位号却从没用过 → 真正实现寄存器内位读写；
  读响应补校验字节数、事务号、站号与 CRC/LRC；异常码翻译成中文并带上异常号。
- **Siemens S7**：上游用「找 0xFF 标记 + 按位换算长度」的启发式解析响应，读字节时长度被除以 8
  → 改为按 S7 头的 `dataLength` 与数据项 transportSize 正规解析；补校验消息号与功能码
  （否则迟到响应会被当成新结果）；建链报文补齐 S7 头的错误类/错误码两字节（上游参数区起点前移 2 字节）。
- **Melsec MC**：上游 UDP 版命令区少一个子命令高字节、长度字段自相矛盾 → UDP 与 TCP 帧逐字节相同；
  `ReadBool` 把每字节当一位用、`Write` 位写每点发一字节 → 改为「每字节 2 点、高 4 位在前」的半字节打包；
  结束码非 0 时上游仍把后续字节当值返回 → 改为一律抛 `DEVICE_ERROR`，长度不足抛 `PROTOCOL_ERROR`。
- **Omron FINS**：上游把位地址算成 `word * 16 + bit` 塞进 3 字节字地址字段（`D100.3` 会变成读 1603 号字）
  → 位访问改为「字地址 2 字节 + 位号 1 字节 + 点数 2 字节」；补 FINS/TCP 的节点地址握手
  （不做会被设备直接丢弃后续命令）；结束码位置从 `readUInt32BE(12)` 修正到帧内 12..13；
  位响应按「每点 1 字节」解释。
- **GE SRTP**：`Buffer` 换 `Uint8Array` 并补越界检查；数据码选择从「地址解析时写死 `isBit`」
  改成「解析只认区、位/字由请求决定」（同一个 `I1` 读位与读字节数据码不同）；`0xD4` 响应的固定
  6 字节不再「补 0 到请求长度」静默掩盖短帧；写应答只认 `0x54`/空的 `0x94`，不再「任何类型 + status=0 都算成功」。

## 目录结构

```text
studio/packages/common/infra-backend/plc4x-ts/
├── shared/                 # 浏览器可安全 import 的一半：纯类型、纯函数、Zod schema
│   ├── types.ts            #   PlcDataType / PlcScalar + 类型名表（唯一一份）
│   ├── tag.ts              #   PlcTag、写权限判据、length 校验、scale/bias 换算
│   ├── address.ts          #   PlcAddress 结构、createAddress、formatAddress
│   ├── byte-order.ts       #   ABCD/BADC/CDAB/DCBA 与各协议族默认值
│   ├── quality.ts          #   PlcSample、good/bad 样本、isGood
│   ├── reading.ts          #   PlcReading、readingOfSample、readingWithEngineering（协议样本/订阅读数 → 统一读数）
│   ├── engineering.ts      #   q·raw²+scale·raw+offset 的正向/反向换算
│   ├── protocols.ts        #   PLC_PROTOCOLS（内置协议清单，唯一一份）
│   ├── protocol-families.ts #  PLC_PROTOCOL_FAMILIES（界面族 → 系列分组，唯一一份）
│   ├── plc-areas.ts        #   三菱/欧姆龙/GE 设备区表与设备号区间
│   ├── plc-point-areas.ts  #   S7 点位区表与地址上界
│   ├── modbus.ts           #   帧格式/站号区间 + 存储区（含驱动短名/功能码）与显示口径
│   ├── plc4x-address.ts    #   平台 PLC4X 地址 → 驱动地址 + PlcTag
│   ├── errors.ts           #   PLC_ERROR_CODES、PlcError、toPlcError
│   ├── schema.ts           #   点表 / 连接参数 / 样本的 Zod 定义（唯一结构来源）
│   └── index.ts            #   手动列名的具名导出（禁止 export *）
├── backend/
│   ├── index.ts            # Cordis 插件入口：Plc4x 服务（注册表 + 连接池）
│   ├── contract.ts         # PlcDriver / PlcSession / PlcConnection / PlcTarget 接口
│   ├── connection.ts       # 连接实现：解析、编解码、切段、质量、重连、串行锁
│   ├── registry.ts         # 驱动注册表（同名栈）
│   ├── transport.ts        # TCP / UDP / 串口传输 + createTransport
│   ├── frame.ts            # FrameBuilder / FrameReader / CRC16 / LRC / hex 工具
│   ├── byte-transform.ts   # 字节序重排与标量、字符串编解码
│   ├── lock.ts             # AsyncLock（FIFO 互斥）
│   ├── log.ts              # PlcLogger 契约
│   ├── serialport.d.ts     # 可选 peer 依赖的最小类型声明（没装 serialport 也能编译）
│   ├── debug/index.ts      # TraceTransport / hexDump / probeTcp（现场排障）
│   └── drivers/
│       ├── index.ts        # BUILTIN_DRIVERS（26 个）
│       ├── modbus/         # address.ts / framing.ts / session.ts / index.ts
│       ├── siemens.ts      # S7comm（含 200 Smart）
│       ├── melsec.ts       # MC 3E（二进制 / ASCII × TCP / UDP）
│       ├── omron.ts        # FINS（TCP / UDP）
│       └── ge.ts           # GE SRTP
├── docs/driver-authoring.md # 新增一个协议族要做什么、硬约束与可复用工具
├── scripts/loopback-e2e.ts # 链路级自检：本地起 Modbus 从站，真 socket 跑通读写与关闭
└── tests/                   # fake-transport.ts / stub-driver.ts + 按协议族、按层分开的测试文件
```

`exports` 的六个入口：`.` / `./backend`（同一个 Cordis 后端入口）、`./shared`（纯类型与纯函数，
浏览器可 import）、`./drivers`（`BUILTIN_DRIVERS` 与各驱动的地址解析）、`./debug`（下面这一节）、
`./web`（浏览器 Web Serial：`WebSerialTransport` / `createWebSerialConnection` / 选口函数）。

## 许可证与来源

本包是上游 `ts-communication` 的衍生作品：

- 上游许可证原文（Academic Free License v3.0，逐字保留）：
  [`LICENSE.upstream`](./LICENSE.upstream)
- 来源、commit、修改范围与商标声明：[`NOTICE`](./NOTICE)
- 本仓库自己的修改以仓库根 `LICENSE`（Apache-2.0）发布

本包名为 `@zjarlin/plc4x-ts`（`private: true`），不发布到公共 registry，也不使用上游的包名与商标。
