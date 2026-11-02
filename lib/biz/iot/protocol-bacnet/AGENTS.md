# BACnet/IP 设备采集

## 入口与依赖

宿主依赖 `//studio/lib/biz/iot/protocol-bacnet`，入口为 `site.addzero.iot.bacnet.BacnetDeviceClients.create()`；常规宿主通过 protocol-reader 的 DeviceClients 装配。模块尚未发布 Maven 制品。

真实 SDK 为 `com.infiniteautomation:bacnet4j:6.1.1`，从 module.yaml 声明的厂商 Maven release 仓库解析。BACnet4J 使用 GPL-3.0-or-later，厂商另提供商业许可；本模块不改变 SDK 许可。传输、报文、响应关联和 BACnet 类型由 SDK 负责，SDK 类型不能泄漏到 device-api 或业务层。

```kotlin
val client = BacnetDeviceClients.create()
val connection = DeviceConnection("bacnet:udp://127.0.0.1:47808?local-device-id=1234", "bacnet")
val session = client.connect(connection)
try {
    val values = session.read(listOf(DeviceAddress("temperature", "analog-input:1/present-value")))
} finally {
    session.close()
}
```

## 配置与能力

目录 code/driverId=bacnet，READ/OBSERVE，subscriptionBased=false。直接向配置的 IPv4 端点单播 ReadProperty；不需要广播发现。OBSERVE 为真实读取轮询，不是 COV。当前不支持写入、设备发现、跨 BACnet 网络路由、BBMD、MS/TP、IPv6 或 BACnet/SC。

点位格式为 `对象类型:实例号/属性[/数组索引]`，类型与属性使用 SDK 名称或数字编号，例如 `analog-input:1/present-value`、`0:1/85`、`device:123/object-list/0`。实例 0 有效，数组索引 0 按 BACnet 规则读取长度。离线 validate 不证明设备在线。

连接参数为 `local-device-id`（默认 0，现场需分配合适实例号）、`local-address`（默认 0.0.0.0）与 `local-port`（默认 0 自动选择）。每会话独立 UDP socket 和 SDK 生命周期。SDK 不接受端口 0，自动模式先选择空闲端口再交给 SDK 绑定，竞争占用会报告连接失败；指定同一本地端口的多会话会明确绑定失败，不能用 SO_REUSEADDR 让报文随机分流。

## 值与生命周期

支持有限数值、二态布尔、字符串、枚举编号、位数组与对象标识字符串。返回值仅为公共标量或集合；空值、未知类型与响应点位不匹配返回 INVALID_DATA，设备明确拒绝返回 BACNET_ERROR，失败 value=null。响应接收时间不冒充设备来源时间。

整轮读取超时或通信异常抛出异常，让宿主标记失联并失效会话。局部超时使用 TimeoutException；外部协程取消保留取消语义。SDK 不重试请求；取消停止等待，未完成的只读 SDK 请求受其超时限制；close 终止 SDK 线程、释放 UDP 并结束等待。宿主负责调度、重连、历史、权限和数据库。

## 验证

在包含 studio/（入口 ./studio/kotlin） 的宿主根目录执行 `./studio/kotlin test -m protocol-bacnet -m protocol-reader`。BacnetDeviceIntegrationTest 通过真实 BACnet4J UDP 服务验证值、错误、变化、超时、取消、恢复与端口释放。库测试不代替平台可执行 JAR、实际模拟器、最新数据和数据库历史验收。
