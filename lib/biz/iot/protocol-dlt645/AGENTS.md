# 电表协议库使用与维护

## 职责与依赖

入口 `site.addzero.iot.dlt645.Dlt645DeviceClients.create()`；宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-dlt645`，只依赖 device-api、Kotlin 协程及 JDK，不启动额外进程。当前没有 Maven 发布。

本模块是有限原生实现，不是完整电表 SDK。已检查 Maven Central 的 Fox-tech 1.2.3 编解码库；其 dlt645-core 直接依赖 Hutool，与本仓依赖约束冲突，未引入。独立验证使用 MIT 的 python-dlt645 0.1.4 固定帧及 Apache-2.0 的 dlt645 3.2.0 客户端，不把 Python 包放进 JVM 运行时。

## 使用

```kotlin
val client = Dlt645DeviceClients.create()
val connection = DeviceConnection("dlt645:tcp://127.0.0.1:37120?meter-address=000000000001", "dlt645")
val session = client.connect(connection)
try {
    val readings = session.read(listOf(DeviceAddress("voltage", "02010100")))
} finally {
    session.close()
}
```

`meter-address` 是必填的十二位十进制表地址，不能使用广播或通配地址。端口默认 37120，仅为透明 TCP 服务的约定，并非协议的标准 TCP 端口。连接无凭据、路径、片段或其他参数。地址为八位十六进制 DI3DI2DI1DI0，不带数值类型后缀。

## 范围

支持 DL/T 645-2007 的 0x11 读取；目录 READ/OBSERVE，subscriptionBased=false，OBSERVE 为实际轮询。

- 当前电能：DI3=00、DI2=00..04、DI1=00..04、DI0=00，四字节无符号 BCD，两位小数。组合/正向/反向有功为 kWh；组合无功1/2为 kvarh。
- A/B/C 电压：02010100..02010300，两字节无符号 BCD，一位小数，V。
- A/B/C 电流：02020100..02020300，三字节有符号 BCD，三位小数，A。
- 总/A/B/C 功率：0203/0204/0205 + 0000/0100/0200/0300，三字节有符号 BCD，四位小数，分别 kW/kvar/kVA。
- 功率因数：02060000..02060300，两字节有符号 BCD，三位小数，无单位。
- 频率：02800002，两字节无符号 BCD，两位小数，Hz。02800003 是一分钟平均功率，不能当作频率。

不提供 1997 版、串口、写入、冻结、校时、广播发现、数据块、后续帧、历史结算、认证或硬件合规保证。宿主负责工程单位、标定、权限、调度、历史和重连。`validate()` 与 TCP 连接成功均不能证明采集在线。

## 生命周期与错误

单会话串行操作，校验完整帧长度、首尾标志、包含首个 68 的校验和、表地址、控制码和回显 DI。处理 0..4 个 FE 前导字节，不以 16 终止符扫描数据。数据域逐字节减 33 后按固定 BCD 解码；有符号值的最高位为符号，无独立符号字节。

0xD1 异常响应产生 `DLT645_ERROR/null`；数值长度或 BCD 错误产生 `INVALID_DATA/null`。协议帧损坏、连接中断及超时抛出异常并关闭会话，后续周期由宿主重连；不补零、不缓存伪造读数、不重放请求。每轮共享超时上限，外部取消保留取消语义，close 解除阻塞。无设备时间时 sourceTimeMillis=null。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录：

```
./kotlin test -m protocol-dlt645 -m protocol-reader -m device-runtime
```

`Dlt645DeviceIntegrationTest` 用独立固定帧和真实 TCP 测试数值、错误、并发、分帧、超时、取消、观察和同端口恢复。`DLT645_PROBE_URL` 指向隔离 ProtoForge 标准向量服务时启用 `Dlt645ExternalIntegrationTest`。正式验收另需实际 JAR、独立客户端、平台读数、变化、断线空值、恢复、历史及桌面冒烟，不能只凭单测增加协议覆盖数量。
