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

## 生命周期与错误

单会话串行；一次 `read` 的总预算是「连接超时 × 请求数」，单次尝试按重试次数摊平，避免一次抖动
吃掉整轮。收到污染帧只是跳过并重试，不会关闭连接；只有真正的连接错误才关闭会话并由宿主重连。

- 精确匹配成功 → `OK`
- 同功能码异常 → `INVALID_ADDRESS`（异常码在 `error` 里）
- 重试耗尽仍无可用帧 → `NO_RESPONSE`

绝不补零、绝不缓存伪造读数、绝不用近似帧凑数。`validate()` 与 TCP 连接成功都不能证明采集在线。

## 验证

```bash
./kotlin build -m protocol-modbus-strict -m protocol-reader
```

2026-11-01 对真实设备 `192.168.14.20` 的验收（36 点位 = 24 DI + 12 AI 集中映射，12 轮）：

| 驱动 | 点级 OK | 完整轮 | 值错误 |
| --- | --- | --- | --- |
| PLC4X（`plc4x:modbus-tcp`） | 264/360（73%） | 0/10 | 大量（`hw` 得 5558/5577/5578，真值 257） |
| 本库（`modbus-strict`，`avoid-byte-counts=3,24`） | 463/480（96%） | 10/12 | 0 |

验收要点：值正确性必须单独校验（例如 `hw` 恒为 257、`fw` 恒为 258），只看 `quality=OK` 会把串值
当成好数据放过去。
