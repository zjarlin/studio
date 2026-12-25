# PLC4X-TS Agent 使用指南

`@zjarlin/plc4x-ts` 是 studio 内**一问一答（寄存器）协议的 PLC 驱动层**：**连接 + 点表 + 结构化地址 +
质量与时间戳**。只管寄存器协议（Modbus / S7 / MC / FINS）；采集模块统一入口是
`@zjarlin/device-client-ts` 的 `ClientRuntime` / `DeviceSession`，本包驱动由 `device-client-ts/backend/plc-adapter.ts`
适配进同一张会话表（`ClientRuntime.open()` 里建 `Plc4x`）。`PlcConnection` 是内部实现面，业务只认 `DeviceSession`。

## 职责边界

- 本包**只有 Node 两半**：`shared/`（纯类型、纯函数、Zod schema，浏览器也能 import）与
  `backend/`（Cordis 服务 + 传输层 + 26 个驱动）。**没有前端半边**，不提供 Vue 组件或页面。
- 不做业务：不认识设备表、租户、采集计划、告警规则、组态画面。它是 `studio/lib/biz/iot*`
  的协议底层，不能反向依赖任何 `biz/` 包，也不能引入 `vue` / `element-plus` / `elysia`。
- 不做调度：什么时候采集由调用方（`lib/biz/iot` 的采集器）决定；本包只负责一次读/写能否成功。
- 不做持久化：样本交给调用方落库，本包不碰数据库、不碰 HTTP 路由。
- **但「一次采样怎么解释」是本包的**：平台 PLC4X 地址 → 驱动地址（`shared/plc4x-address.ts`）、
  工程换算 `q·raw²+scale·raw+offset`（`shared/engineering.ts`）、协议样本 → 统一读数
  （`shared/reading.ts` 的 `readingOfSample()` 与 `readingWithEngineering()`）。
  这三样只由协议知识决定，与租户/设备/采集计划无关；留在业务包里会让每个采集入口复制一份，
  而副本漂移的症状是「同一个地址在两条链路上读出来不是一个值」，没有任何报错。
  业务侧只保留「平台字段叫什么」的命名映射。**「质量非 `OK` 就置空」这条门控也只在本包**：
  轮询型与订阅型各写过一遍三元表达式，漏判一次就会把失败读数当成功值写进历史。
- **协议词汇表也在本包，且各只一份**：类型名与字节宽度（`shared/types.ts` 的
  `PLC_DATA_TYPE_SPECS`）、类型下拉（`PLC_NUMERIC_TYPE_NAMES` / `PLC_TEXT_TYPE_NAMES`）、
  Modbus 存储区（含**驱动短名与读功能码**，`MODBUS_DRIVER_AREAS`）与「PDU 偏移 / 寄存器编号 /
  传统引用号」三档显示口径（`shared/modbus.ts`）、字节序两套记法与中文标题
  （`shared/byte-order.ts` 的 `PLC_DATA_FORMAT_NAMES` / `dataFormatLabelOf()`）、
  S7 点位区与地址上界（`shared/plc-point-areas.ts`）、三族设备区与设备号区间
  （`shared/plc-areas.ts`）、字内位号上界（`shared/types.ts` 的 `PLC_WORD_MAX_BIT`）。
  点位编辑器、驱动目录、地址换算都读这里，**不维护第二份**。

## 真实依赖入口

- 公共入口：`package.json` 的 `exports`，共六个 ——
  `.` 与 `./backend`（同一个 Cordis 插件入口 `backend/index.ts`）、
  `./shared`（浏览器可安全 import 的一半）、
  `./drivers`（`BUILTIN_DRIVERS` 与各协议的地址解析）、
  `./debug`（`TraceTransport` / `hexDump` / `probeTcp`）、
  `./web`（浏览器 Web Serial：`WebSerialTransport` / `createWebSerialConnection` / 选口函数）。
- 仓库内消费一律写包名加子路径（`@zjarlin/plc4x-ts/shared`），不要写跨包的深层相对路径。
- 运行期依赖 `@deepseek-ai/cordis`（服务与插件生命周期）与 `zod`（配置与点表校验）。
  除此之外没有运行期依赖：日志是本包自己的 `PlcLogger` 函数端口（`backend/log.ts`），
  **不依赖任何日志库，也不依赖其它 `@zjarlin/*` 包** —— 本包要能被单独安装与测试；
  宿主接自己的 logger 时适配一次 `plc.onLog` 即可。新增依赖由 `tests/dependency-boundary.test.ts` 拦截。
- 串口是**可选**依赖：只在真正用串口时才 `await import("serialport")`，而它**不写进本包清单**
  ——写进去 `bun run install` 就会连原生绑定一起装，无串口的 CI 白付编译代价。需要串口的宿主
  自己 `bun add serialport`；类型用包内的最小声明 `backend/serialport.d.ts`，不引 `@types/serialport`。
- SSH 跳板机同样按可选依赖处理：首次出现带 `ssh.host` 的连接才动态装载 `ssh2`，不写进本包清单；
  需要它的宿主（当前为 SCADA 插件）自己声明依赖，类型只用包内 `backend/ssh2.d.ts` 的最小表面。

## 最小使用

```ts
import { Context } from "@deepseek-ai/cordis"
import { Plc4x } from "@zjarlin/plc4x-ts"

const ctx = new Context()
await ctx.plugin(Plc4x, { timeoutMs: 3_000 }) // 异步启动：不 await 就读 ctx.plc 会拿到 undefined

const line = await ctx.plc.connect("modbus-tcp://10.0.0.5:502?unit-id=1", [
  { id: "line1.speed", address: "holding:0", dataType: "uint16", scale: 0.1 },
])

const sample = await line.read("line1.speed")
if (sample.quality !== "good") console.warn("采集失败", sample.error?.code)
else console.log(sample.value, sample.timestamp)
```

以上是驱动层用法；采集业务不要直接写。`ClientRuntime.open({ addresses: { tagOf }, clients: [...] })` 会把本包驱动
注册成 `DeviceClient`，业务只调 `runtime.read(connection, address)`（`DeviceReading`，质量码 `"OK"` 或错误码）。

**连接一律用 URI**（`<protocol>://host:port?key=value`，与 Apache PLC4X 同形）：

- 协议自己的参数（S7 `rack`/`slot`、MC `network-no`/`pc-no`、FINS `station`/`client-node`、
  串口 `baud-rate`/`parity`…）只能出现在 query 里，不许再加到 `PlcConnectOptions` 的顶层。
- 未知参数**报错**（`detail.accepted` 列出该协议接受的键）。读数据库里的存量 Kotlin 连接串时用
  `createFromConnectionString()`（宽容模式，未实现的键进 `ignored` 并打 warn）。
- 扁平 `connect({ driver, host, port, … })` 仍保留（迁移期脚本），与 URI 走同一个 `resolve()`；
  两条入口最终都归一成一条打码 URI，不存在两套语义。
- 日志、HTTP 回显一律用 `connection.uri`（已打码）或 `redactPlcUri()`；凭据按 PLC4X 惯例放
  query，只有声明 `supportsAuth` 的驱动接受（当前 26 个现场总线协议都是 `false`）。
  被接受的凭据下发给 `PlcSessionContext.auth`，**不要**自己再解析一次 query。
- 入口串必须能吃下这两种真实形状（`tests/uri-entry.test.ts` 逐条守）：
  `plc4x:s7://…`（`plc4x:` 是命名空间，解析前剥掉）与 `fins:udp://…`
  （存量式第二段决定变体，见 `TRANSPORT_QUALIFIED_PROTOCOLS`）。
- `formatPlcUri()` 负责给 IPv6 补方括号；任何地方拼 authority 都走 `authorityOf()`，
  不要内联 `${host}:${port}`——`modbus-tcp://::1:502` 不是合法 URL。

完整 API（`create` / `get` / `list` / `close` / `registerTags`、点表语义、错误码、字节序、
26 个驱动的地址写法、现场排障工具）见 [`README.md`](./README.md)。

## 生命周期与错误

- 连接由服务建、由服务收：插件卸载时统一 `close()`，不会留下半开的 socket。
- 驱动注册表是**同名栈**（后注册者生效、退订只摘自己、卸载自动回落到下一层），
  不是「单值 + previous 快照」——快照式回退会让后注册者的 disposer 复活已卸载的驱动。
- **建链失败抛 `PlcError('CONNECT_FAILED')`**（配置错误或设备离线，应在启动阶段暴露）；
  **读写失败返回 `quality: 'bad'` 的样本**（带上 `error.code`，不要判 `value` 是否为空）。
- 一条连接上的所有往返串行（`AsyncLock`）：PLC 一问一答不允许并发，并发会让事务号串台。
- 驱动**不得自己建 socket**，一律走 `context.transport`；会话只管帧，字节序/工程换算/质量/时间戳
  都归 `PlcConnectionImpl`，驱动再实现一遍会让 `dataFormat` 叠两次。

## 验证

本地可做编辑、静态核对与 `node --test` 纯函数用例；本包测试要跑 `bun` 与真实 socket，本地没有 `bun`（`bun: command not found`），这部分在容器或 182 TeamCity 执行。

```bash
# 182，容器内（宿主机没有 bun）
docker run --rm -v "$PWD/studio:/w" -w /w/packages/common/infra-backend/plc4x-ts oven/bun:1.3.14 \
  sh -c 'bun install --frozen-lockfile && bun test tests && bun x tsc --noEmit -p tsconfig.json'

# 链路级自检：本机起 Modbus TCP 从站，真 socket 跑通读写与关闭（单测全走假传输，不碰 socket）
docker run --rm -v "$PWD/studio:/w" -w /w/packages/common/infra-backend/plc4x-ts oven/bun:1.3.14 \
  sh -c 'bun scripts/loopback-e2e.ts'
```

新增协议族先读 [`docs/driver-authoring.md`](./docs/driver-authoring.md)：

- 一个协议族 = 一个 `backend/drivers/<family>/` 目录（或 `<family>.ts`），只做地址解析、
  帧编解码、驱动声明三件事；
- **连接参数必须声明在 `connectionParameters`**（名字 / 别名 / 类型 / 范围 / 默认值 / 是否敏感 /
  是否 `role: "station"`），并把它们接到会话里 —— 声明完不接线等于「填了不生效」，
  比没这个参数更难查。宿主界面（`iot-assembly` 的驱动目录）按这份声明生成表单，
  不会另写一张表；
- `capabilities.maxBytesPerRequest` 必须诚实（它是单次报文上限，连接层靠它切段，声明过大
  现场大点表必炸）；
- 禁止 `any`；`noUncheckedIndexedAccess` 开着，数组下标要么先判长度，要么 `arr[i]!` 并注明长度已保证；
- 注释写「为什么」而不是「做了什么」；Prettier 无分号、双引号、行宽 100（与本包现状一致）。

## 不能做的事

- 不要在宿主 `ui/` 或其它 studio 包里复制一份协议实现；本包是唯一实现。
  界面上「按协议各自成块」的摆放可以留在业务包（哪个字段和哪个字段并排），但**字段集合、
  取值域、进制、默认值**一律来自 `describeDriverRegistry()` 的 `connectionParameters` /
  `transportParametersOf()` / `CONNECTION_PARAMETERS`：业务包只决定摆哪儿。
- 十六进制参数（`kind: "hex"`）在 URI 里必须写 `0x…`。`formatPlcUri()` 靠可选的 `specs`
  判断哪些键是 hex；自己拼 query 或用扁平入口时都要把它传进去，否则写出的串会被
  `parsePlcUri()` 读成另一个数（`parseInt("255", 16) === 597`）。
- 数据位的合法档位由帧格式回答（`modbusSerialDataBitsOf()`），不是在页面上按协议名过滤；
  站号区间同理（`modbusStationRange()`）。
- 「这一项是接线方式还是链路上的行为」由声明的 `link` 回答，不是由 `transport === "serial"`：
  波特率 / 数据位 / 停止位 / 校验位标 `link: true`（界面把它们与串口设备名放在同一格），
  建链超时 / 往返超时 / 断链重连不标（界面留在「传输参数」，与 TCP 连接同一位置）。
  用 `transport === "serial"` 一刀切，同一个「建链超时」会在两种连接里出现在两个不同分组。
  这包括**地址换算、工程换算与读数质量码映射**：业务侧出现第二份 `toPinyin` 式的
  `convertXxxAddress()` / `scaled()` / `qualityToPlatform()` 就说明该下沉了。
- 也不要在业务侧再出现一份**协议词汇清单**：`numericTypes`、`modbusAreas`、`s7Areas`、
  `plcDeviceAreas`、`40001` / `65536` / `2097151` 这类数组或上界，一律从本包的
  `PLC_DATA_TYPE_SPECS` / `PLC_NUMERIC_TYPE_NAMES` / `MODBUS_AREA_SPECS` / `S7_AREA_SPECS` /
  `PLC_DEVICE_AREAS` / `PLC_AREA_LIMITS` / `S7_ADDRESS_LIMITS` / `modbusReferenceOf()` 派生。
  判据是「下拉里的选项」与「地址换算认的写法」必须由同一个常量产生 —— 两份漂移的症状
  全是静默的：选得到但转换不了、字设备配成 BOOL 读回一段错位数据、地址差一位读错点。
- 不要在本包另开第二份协议清单：`PLC_PROTOCOLS` 是唯一一份，`BUILTIN_DRIVERS` 与平台目录都从它取，
  `tests/plc4x-address.test.ts` 断言两者闭合。
- 界面上的「协议族 → 系列」两级也住在本包：`shared/protocol-families.ts` 的
  `PLC_PROTOCOL_FAMILIES`。它只回答分组与顺序（Modbus / Siemens S7 / MC / FINS / GE），
  不回答「有没有这个协议」——那不是第二份清单。新增内置协议时**必须**同步加一条成员，
  `tests/protocol-families.test.ts` 断言族表与 `PLC_PROTOCOLS` 不重不漏；漏登记的后果不是报错，
  而是驱动装上了、级联选择器里找不到。`series` 是第二列显示名（`S7-1200 / 1500 / 300 / 400`），
  不是协议名，落库与拼 URI 只认 `protocol`；归一只有 `normalizeProtocolName()` 一份。
  页面要分组就调 `groupByProtocolFamily()`，不要在业务包里再 reduce 一张「族→协议」表。
- 不要把 `shared/` 的内容改成依赖 `node:net` / `node:dgram` / `serialport` / `Buffer`——
  前端表单直接复用这些 schema。
- 不要在本包写 `export *`：`backend/index.ts` 的顶层 `name` / `provide` / `Config` 是 Cordis
  插件元数据，被同名导出顶掉会让插件永远 PENDING。
- 不要承诺「已在真实 PLC 上验证」：见 README「限制与未验证项」，现场验证是上线前的必做项。
- 不要把本包当协议总入口（订阅型 MQTT / OPC UA / IEC104 不在本包），也不要在此处理事件/订阅/调用。
