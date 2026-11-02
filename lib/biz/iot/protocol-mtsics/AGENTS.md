# MT-SICS 称重终端协议库使用与维护

## 边界与依赖

入口 `site.addzero.iot.mtsics.MtsicsDeviceClients.create()`，宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-mtsics`，只依赖 device-api 与 Kotlin 协程，不启动额外进程，也没有 Maven 发布。

本模块是有限原生实现，不是完整 MT-SICS SDK。没有可复用的 JVM 制品；帧格式与三个独立实现交叉核对：`Atlantis-Software/mt-sics`（MIT，Node.js 客户端）、`bas-dehaan/MT-SICS`（Apache-2.0，Go）、`mdcurt/mt-sics-emulator`（MIT，服务端模拟器）。这些实现只作协议核对，未引入运行时。

## 使用

```kotlin
val client = MtsicsDeviceClients.create()
val connection = DeviceConnection("mtsics:tcp://127.0.0.1:1701", "mtsics")
val session = client.connect(connection)
try {
    val readings = session.read(listOf(DeviceAddress("net", "net")))
} finally {
    session.close()
}
```

端口默认 1701，是称重终端以太网模块的常用端口；当前实现按透明 TCP 承载 ASCII 帧，不声明串口参数与终端菜单配置语义。连接不能包含凭据、路径、片段或其它参数。

READ 与 OBSERVE 共用同一套真实命令，OBSERVE 是轮询，`subscriptionBased=false`。

| 点位地址 | 数据含义 |
| --- | --- |
| `net` | 净重，取自 `S` 的读数 |
| `stable` | 读数是否稳定，由响应中的 `S`/`D` 得出 |
| `zero` | 净重是否为 0 |
| `range` | 量程状态：0 正常、1 超载、-1 欠载 |

**没有只读的皮重或毛重查询。** MT-SICS 的 `T`/`TI` 是"执行去皮"，`Z`/`ZI` 是"清零"，`@` 是复位，`SIR` 是连续输出——它们都会改变终端状态。采集链路因此只发 `S`：`tare`、`gross` 等地址会被明确拒绝，而不是偷偷用 `T` 去"读"皮重（那会把当前重量反复设成皮重、净重恒为 0）。需要去皮、清零或连续输出时，由显式控制通道实现并单独验收。

## 生命周期与错误

请求串行执行。一轮读取只发一条 `S`，同时得到读数、稳定状态与量程状态；不跨轮次缓存。响应必须回显命令、以 CRLF 结束且包含 `S`/`D` 状态字段。

语法错误 `ES` 与拒绝 `I` 抛出异常并关闭会话，由宿主重连；超载 `+`、欠载 `-` 只反映为 `range` 状态，读数本身返回坏质量空值，不补零、不重放。重量字段必须是有限数。`sourceTimeMillis` 保持为空，因为协议没有时间戳。外部取消保留取消语义，`close()` 解除阻塞读写。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```
./kotlin test -m protocol-mtsics -m protocol-reader -m device-runtime
```

`MtsicsDeviceIntegrationTest` 用独立构造的固定帧与真实 TCP 覆盖帧解析、净重、稳定与量程状态、只读命令序列、语法错误、并发、超时、取消、观察与同端口恢复。正式验收还需要模拟器独立客户端、真实平台产品/设备配置、最新值、变化、失联空值、恢复、分页历史和桌面冒烟，不能只凭库测试增加协议覆盖数。
