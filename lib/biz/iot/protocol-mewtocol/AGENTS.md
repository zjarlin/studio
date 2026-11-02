# 松下 MEWTOCOL 协议库使用与维护

## 边界与依赖

入口 `site.addzero.iot.mewtocol.MewtocolDeviceClients.create()`，宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-mewtocol`，只依赖 device-api 与 Kotlin 协程，不启动额外进程，也没有 Maven 发布。

本模块是有限原生实现，不是完整 MEWTOCOL SDK。没有可复用的 JVM 客户端库：Maven Central 上没有 Panasonic MEWTOCOL 制品；参考实现 `hiroeorz/mewtocol-go`（MIT，提交 `d1224fea4182b833797f7f1984753cb23dc0e5d2`）是 Go 且 2014 年后未更新，`OpenLogics/MewtocolNet`（GPL-3.0）是 .NET，两者都不能进入 JVM 运行时。帧格式与 BCC 取值以这两个独立实现和模拟器固定向量交叉核对，不复用它们的代码。

## 使用

```kotlin
val client = MewtocolDeviceClients.create()
val connection = DeviceConnection("mewtocol:tcp://127.0.0.1:2049?station=1", "mewtocol")
val session = client.connect(connection)
try {
    val readings = session.read(listOf(DeviceAddress("temperature", "DT100:FLOAT32")))
} finally {
    session.close()
}
```

`station` 是必填的十进制站号，取值 1 到 99；不支持 `EE` 广播。端口默认 2049，是 MEWTOCOL/TCP 的常用端口，但当前实现按透明 TCP 承载 ASCII 帧，不声明 Ethernet 模块的全部连接管理语义。连接不能包含凭据、路径、片段或其它参数。

READ 与 OBSERVE 共用同一套真实读帧，OBSERVE 是轮询，`subscriptionBased=false`。

| 点位地址 | 数据含义 |
| --- | --- |
| `DT0:UINT16` / `DT10:INT16` | DT 字区单字，无符号或有符号 |
| `DT100:FLOAT32` | DT 连续两字，低字在低地址，IEEE 754 单精度 |
| `DT200:INT32` / `DT210:UINT32` | DT 连续两字，低字在低地址 |
| `LD5:UINT16` / `FL0:UINT16` | LD / FL 字区，语义同 DT |
| `R0:BOOL`、`Y0:BOOL`、`X0:BOOL` | 触点区单点，值只能是 0 或 1 |

字区只允许 DT/LD/FL。WR 是 FP 系列内部字继电器，`RDD` 不读取该区，因此解析时明确拒绝而不是悄悄映射到 DT；需要读 WR 时必须先确认目标 PLC 的实际协议命令并单独验证。触点只允许 X/Y/R/T/C/L，接点号 0 到 9999。

不提供写入、强制置位、监控注册（%RM/%WM）、PLC 状态读取（%MS/%MG）、串口、发现或硬件合规保证。其它厂商或型号的区码差异需要单独验证，不能按本表直接套用。

## 生命周期与错误

请求串行执行。同一字区内的连续点位会合并为一次 `RDD`，单次请求不超过 27 字（MEWTOCOL 帧长上限 118 字符）；触点按单点 `RCS` 读取，避免字单位 `RCC` 的位序歧义。响应校验 BCC（含首个 `%`）、站号、回显命令与数据长度，帧长超过上限立即失败。

PLC 的 `!` 错误响应抛出异常并关闭会话，由宿主重连；短响应、BCC 不符、非法十六进制或非有限浮点数产生 `INVALID_DATA/null`，不补零、不重放。`sourceTimeMillis` 保持为空，因为协议没有时间戳。外部取消保留取消语义，`close()` 解除阻塞读写。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```
./kotlin test -m protocol-mewtocol -m protocol-reader -m device-runtime
```

`MewtocolDeviceIntegrationTest` 用独立构造的固定帧与真实 TCP 覆盖字区/触点读值、字序、错误响应、坏数据、合并请求、并发、超时、取消、观察与同端口恢复。正式验收还需要模拟器独立客户端、真实平台产品/设备配置、最新值、变化、失联空值、恢复、分页历史和桌面冒烟，不能只凭库测试增加协议覆盖数。
