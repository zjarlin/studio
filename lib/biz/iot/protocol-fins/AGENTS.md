# FINS 单网络设备采集

## 入口与职责

宿主依赖 `//studio/lib/biz/iot/protocol-fins`，入口为 `site.addzero.iot.fins.FinsDeviceClients.create()`；平台通过 protocol-reader 的统一 `DeviceClients` 消费。本模块尚未发布 Maven 制品，不需要独立进程或新的 sidecar。

实现依赖 device-api、Kotlin 协程与 JDK 通道，负责 FINS/TCP 节点协商、FINS/UDP 单播和 MEMORY AREA READ（0101）。没有可直接采用的完整、明确许可的 JVM SDK，因此这是有限原生实现，不得描述为使用成熟第三方 FINS SDK。协议参考 Omron W342《CS/CJ/CP/NSJ Communications Commands Reference Manual》与标准 FINS/TCP 节点协商报文。官方参考：<https://files.omron.eu/downloads/latest/manual/en/w342_cs_cj_cp_nsj_communications_commands_reference_manual_en.pdf>。

```kotlin
val client = FinsDeviceClients.create()
val session = client.connect(DeviceConnection("fins:tcp://127.0.0.1:9600", "fins"))
try {
    val values = session.read(listOf(DeviceAddress("temperature", "DM100:FLOAT32")))
} finally {
    session.close()
}
```

## 配置与实际能力

目录 code/driverId=fins，支持 READ/OBSERVE，subscriptionBased=false。OBSERVE 是真实读取轮询，不是设备推送。当前不提供写入、控制器动作、原生事件、发现、跨网络路由、EM/定时器/计数器区域或字符串/数组点位。

- 连接：`fins:tcp://主机:9600` 或 `fins:udp://主机:9600`。
- `source-node`：TCP 默认 0 请求服务端分配，UDP 默认 10；现场需配置唯一节点号。
- `destination-node`：TCP 默认协商结果，显式值须与服务端相同；UDP 默认 1。
- `word-order`：`high-first`（默认）或 `low-first`；只调整 32/64 位数值的字顺序，单个 16 位字保持网络字节序。按实际设备内存布局配置，不能依据协议名称猜测浮点字序。
- 点位：`DM100:FLOAT32`、`D200:UINT16`、`CIO0.3:BOOL`；支持 CIO、DM/D、WR/W、HR/H、AR/A；字地址 0–65535，位偏移 0–15。
- 类型：BOOL、INT16、UINT16、INT32、UINT32、FLOAT32、FLOAT64。BOOL 必须包含位偏移，其他类型不能包含位偏移；多字值不得越过地址边界。

`validate()` 只校验配置，不证明在线。TCP 成功协商和 UDP 创建套接字同样不能代替实际采集成功。

## 生命周期与错误

每个会话独占传输连接，同一会话串行请求并检查事务号、命令以及源/目标节点。TCP 按报文长度完整读取，限制响应大小；UDP 丢弃旧事务，不接受其他端点报文。响应保留位按规范忽略。请求不自动重发。

设备明确返回非零结束码时，点位为 FINS_ERROR、value=null；错误数据长度、非法位值或非有限浮点值为 INVALID_DATA、value=null。整次通信失败抛出异常并关闭会话，宿主在后续采集周期重连；失败不补零，不缓存旧值冒充新值。无设备来源时间时 sourceTimeMillis=null。

整轮操作使用配置超时；局部超时为普通通信异常，外部取消保留取消语义。关闭连接立即解除阻塞等待。宿主负责采集调度、重连、模型及标定、权限、历史和数据库。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行 `./studio/kotlin test -m protocol-fins -m protocol-reader -m device-runtime`。`FinsDeviceIntegrationTest` 用独立固定帧向量和真实 TCP/UDP 套接字验证数值、字序、错误、旧事务、超时、取消、变化、并发与原端口恢复。

固定帧测试不能单独证明真实设备兼容。发布前仍需用独立 SDK 和目标模拟器验证实际报文，并验收平台可执行 JAR、真实采集、变化、失联空值、恢复与数据库历史；桌面使用同一模块，不复制实现。
