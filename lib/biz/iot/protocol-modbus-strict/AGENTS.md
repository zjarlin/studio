# 严格 Modbus 读取库使用与维护

## 职责与依赖

入口 `site.addzero.iot.modbusstrict.StrictModbusDeviceClients.create()`；宿主通过 protocol-reader 的
`DeviceClients` 消费（`driverId = "modbus-strict"`）。只依赖 device-api、Kotlin 协程与 JDK，不引入
PLC4X 或任何第三方 Modbus 库，不启动额外进程。

## 为什么需要它

通用 Modbus 驱动（PLC4X）只按事务号匹配响应。这在透明网桥后面是危险的：USR-TCP232 一类
Modbus 网关模式下，**任意**客户端收到的响应会被广播给**所有** TCP 连接，并且只回填该连接最近
一次请求的事务号。于是邻居的一整块数据会被套上我方事务号送进来；PLC4X 不校验字节数，会把它
当成我方一个寄存器的值解码，得到「格式正确、数值完全错误」的读数。

2026-11-01 在 `192.168.14.20`（AI-K1000 DI24 网关，网口经 USR-TCP232 模块）实测：PLC4X 读
`input-register:1:INT` 得到 5558/5577/5578 等值，而真值是 0x0101=257；同一批点位里 `input-register:11`
甚至被解码成 `INVALID_VALUE`。根因不是设备坏，而是 24 字节的邻居帧（下游 AI12 的 12 路数据）
被套上我方事务号后，被当成 1 个寄存器的响应。

本库用三层匹配 + 长度规避把它变成结构上不可能混淆：

1. **事务号**必须等于本次请求；
2. **功能码**必须等于本次请求（异常码只认 `功能码 | 0x80`）；
3. **字节数**必须同时满足「声明值 = 实际剩余长度 = 期望值」。

再加 `avoid-byte-counts`：把邻居的响应字节数列出来，驱动会主动缩小请求，让本连接的每个请求
的响应长度都落在这些值之外。只要长度不同，广播帧就不可能被当成我方数据。

## 使用

```kotlin
val client = StrictModbusDeviceClients.create()
val connection = DeviceConnection(
    "modbus-strict:tcp://192.168.14.20:502?unit-id=1&retries=5&avoid-byte-counts=3,24",
    "modbus-strict",
    8000,
)
val session = client.connect(connection)
val readings = session.read(listOf(DeviceAddress("hw", "input-register:1:INT")))
```

连接参数（全部可选）：

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `unit-id` | 1 | 从站地址（`0` 表示不校验回显的单元号） |
| `max-registers-per-request` | 125 | 单请求寄存器上限 |
| `max-bits-per-request` | 2000 | 单请求位上限 |
| `retries` | 3 | 单块重试次数，每次轮换事务号 |
| `avoid-byte-counts` | 空 | 必须回避的响应字节数，逗号分隔 |

点位地址沿用 PLC4X 的 1 基书写：`holding-register:101:INT`、`input-register:3:INT`、
`discrete-input:1`、`coil:1`。`:INT`/`:UINT` 后缀只做语法校验，寄存器值恒按无符号 16 位读出。

## 范围

只实现读取与轮询式观察（`READ`、`OBSERVE`）。不提供写入、设备操作与原生事件——写入需要可验证的
确认语义，本库不做猜测。不实现 RTU/ASCII 传输、网关集中映射之外的地址换算、32 位/浮点拼接或
字节序选项：这些属于工程单位与点位语义，由平台装配层负责。

**定位已明确为「防串值的只读诊断通道」，不再考虑补 FC05/06/16 写入或 32 位/浮点**：广播污染的
链路无法给出写入确认语义，把写入能力加进来只会把「读数不可信」扩散成「控制也不可信」。需要
写时请在同一设备另配一条 `plc4x:modbus-tcp` 连接；目录名称、`write/invoke/events` 的异常消息
都写明了这一点，避免用户切过来才发现不能下发控制。

## 目录、界面与现场自检

- `avoid-byte-counts` 已写进 `protocols()` 的 `options`，前端由 `ConnectionOptions.vue` 按驱动目录
  统一渲染（含中英文标签与说明），不再由 `ConnectionEditor.vue` 硬编码一个隐藏输入。
  `connectionExample` 故意**不带**它：它是现场特定的帧形状，写进示例会被当成通用默认值。
- 连接编辑页不设常驻告警或一键切换按钮：需要严格驱动时，在协议下拉里选择 `modbus-strict`
  （仅 `protocolMode='selectable'` 可选）。`selectDriver` 会保留主机/端口/Unit ID 与已填的
  `avoid-byte-counts`，来回切换不丢现场实测值。
- 邻居帧形状用 `FrameContaminationProbe.detect(...)` 现场测得：它统计「事务号被回填但功能码/字节数
  不符」与「其它事务号」的帧，并给出 `avoid-byte-counts` 候选值。自检是**独立诊断入口**（CLI 或
  程序化调用），不进自动采集：现场网关「同一时刻只服务一个客户端」，自动插入额外连接会抢占采集。
  后续若要接入试读/健康检查页，应由业务层显式触发，而不是放进 `DeviceClient.connect()`。

## 生命周期、重连与按块降级

单会话串行；一次 `read` 的总预算是「单次尝试时间 × (块数 + 2)」，单次尝试按重试次数摊平，避免
一次抖动吃掉整轮。块数按 `read` 实际切出的请求数计算，不是点位个数。

平台自带两层容错，用来对付**会在采集侧正常断连的现场网关**（2026-11-08 天津电表网关实测：每条
TCP 只服务 2–3 次交换，空闲约 1 秒即断，同一时刻只服务一个客户端）：

1. **断连即重连重试同一块**。对端 `close`/`RST`（`Broken pipe`、`EOF`、`设备连接已关闭`）时，驱动
   丢掉这条传输、清空半帧缓冲，下一次尝试用**新连接**重发同一块。重连计入 `retries`，不额外
   增加尝试次数，设备真离线时不会无限重连。为区分「设备慢」与「连接被半关闭」，**连续两次**一个
   字节都没收到才判定连接不可用并换新连接；第一次仍留在原连接上重试。
2. **重试耗尽只坏这一块**。该块点位标为坏质量，同轮其它块继续读并照常返回 `OK`，部分成功不会
   因为一块失败而整轮作废。

| 结果 | quality | 说明 |
| --- | --- | --- |
| 三层匹配成功 | `OK` | 值来自本请求的响应 |
| 同功能码异常 | `INVALID_ADDRESS` | 设备真正拒绝，异常码在 `error` 里 |
| 连接级失败 | `NO_RESPONSE` | `error` 写明连接中断/重连后仍失败的原因 |
| 重试耗尽没有可用帧 | `NO_RESPONSE` | 设备在超时内没给出可校验的响应 |

绝不补零、绝不缓存伪造读数、绝不用近似帧凑数；也**绝不**把「重连过」当成数据可信。`validate()`
与 TCP 连接成功都不能证明采集在线。

宿主侧的配套约定（`iot-assembly`）：一轮里有好点位时采集状态记 `DEGRADED`（界面「部分点位异常」），
只有全部点位都坏才记 `ERROR` 并进入指数退避；`last_success_at` 按「至少有一个点 OK」刷新。否则
现场网关稳定丢一块就会让整台设备显示断线，真正离线反而被淹没。

## 只读

只有 `READ`/`OBSERVE`，没有任何写入路径，也不通过重连触发任何隐藏写操作。与旧平台同时读取同一
设备是允许的（旧平台 `okm-platform-tianjin-server` 同样只读）。

## 验证

```bash
./studio/kotlin test -m protocol-modbus-strict    # 含断连重连/按块降级/污染帧回归
./studio/kotlin test -m protocol-reader -m iot-assembly
```

`src/test/kotlin/.../StrictModbusFixture.kt` 是最小 Modbus TCP 从站桩，可按连接序号与请求序号
决定应答/污染/断开/静默；新增容错用例优先复用它，不要在测试里连真实设备。

2026-11-01 对真实设备 `192.168.14.20` 的验收（36 点位 = 24 DI + 12 AI 集中映射，12 轮）：

| 驱动 | 点级 OK | 完整轮 | 值错误 |
| --- | --- | --- | --- |
| PLC4X（`plc4x:modbus-tcp`） | 264/360（73%） | 0/10 | 大量（`hw` 得 5558/5577/5578，真值 257） |
| 本库（`modbus-strict`，`avoid-byte-counts=3,24`） | 463/480（96%） | 10/12 | 0 |

验收要点：值正确性必须单独校验（例如 `hw` 恒为 257、`fw` 恒为 258），只看 `quality=OK` 会把串值
当成好数据放过去。
