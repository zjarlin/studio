# MQTT 客户端：Agent 使用指南

## 边界与依赖

仓库依赖 `//studio/lib/iot/protocol-mqtt`；公共入口 `site.addzero.iot.mqtt.MessageDeviceClients.create()`，返回 device-api 的 `DeviceClient`。宿主统一装配使用 `//studio/lib/iot/protocol-reader` 的 `DeviceClients.create()`。未发布 Maven 制品。协议通信复用 Eclipse Paho 1.2.5，JSON Pointer 复用 Jackson；SDK 类型均为 internal，不得泄漏到公共接口或业务代码。

PLC4X 当前安装目录没有 MQTT 驱动，本模块 driverId 为 `mqtt`，不是 `plc4x:mqtt`。不要创建伪 PLC4X 实现。当前支持 MQTT 3.1.1，TCP/TLS；没有承诺 MQTT 5、WebSocket、二进制厂商报文解码或通配符批量发现。

## 最小调用

```kotlin
val client = MessageDeviceClients.create()
val settings = DeviceConnection("mqtt:tcp://127.0.0.1:1883?qos=1&max-age-ms=10000", "mqtt")
client.validate(settings, listOf(DeviceAddress("temperature", "device/state#/temperature")))
val session = client.connect(settings)
try {
    val result = session.write(listOf(DeviceWrite("temperature", "device/command#/temperature", 25)))
    val feedback = session.read(listOf(DeviceAddress("temperature", "device/state#/temperature")))
    // 或消费 session.observe(addresses)，用于逐消息采集。
} finally { session.close() }
```

示例所需 Broker 可用 `device-simulator` 的 MQTT 模板启动；此客户端模块自身不启动 Broker。`mqtt:ssl://host:8883` 使用 JVM 默认信任库进行 TLS 验证，不提供跳过证书验证选项。用户名、密码使用 URL 编码查询参数 username/password，禁止写入日志；密码在目录元数据中标记为 secret。

## 地址与运行语义

- 点位为具体主题加可选 `#/JSON/Pointer`，例如 `device/state#/power/voltage`。不带 # 表示整个 JSON 值；字符串也须为 JSON 字符串。读取支持 RFC 6901 路径；写入按对象字段构造 JSON，可发布整个 JSON 数组，但不在字段路径中创建数组。
- 读主题和指令主题分别由属性绑定配置。模拟器要求它们互不重叠，避免反馈循环。
- 会话使用随机唯一 ClientId、clean session，无自动重放写入。connect/subscribe/publish 有界等待；宿主捕获断线后重建会话与订阅。重复 close 安全，关闭及取消须释放网络线程。
- `read()` 订阅后等待首次实时报文，随后返回当前值。`observe()` 原生接收消息；不要用轮询缓存采集代替消息流。宿主负责持久化、租户、授权与重连退避。
- `sourceTimeMillis` 为接收时刻，不是设备采样时刻。MQTT 3.1.1 保留消息没有可信源时间，质量为 RETAINED，值为 null；新上报才变为 OK。未到达为 NO_DATA，超过 max-age-ms 为 STALE，非法 JSON/字段缺失为 INVALID_VALUE，断线由宿主记为 CONNECTION_ERROR。Broker 心跳不能延长点位有效期。
- QoS 0/1/2 可配，默认 1。写入质量 OK 仅表示协议层完成：acknowledgement 为 TRANSPORT（QoS0）或 BROKER，state 为 PUBLISHED；不代表设备执行成功。用同属性 WAIT 反馈步骤确认动作；UNKNOWN 不重发。
- 每个观察者队列最多 1024 条，报文上限 1 MiB，溢出明确中断订阅；没有静默丢弃。QoS 与数据库事务不是一个事务，不承诺断电不丢、去重或数据库 exactly-once；需要设备序列号和持久消息链路的场景由宿主实现。

## 维护与验证

文件职责：BrokerSettings 解析连接选项；TopicAddress 映射 JSON；MessageDeviceSession 管会话；MessageInbox 管消息与有界观察者。不要在库内加入 HTTP、数据库、调度或厂商业务规则。

在包含 studio 和 ./kotlin 的宿主根目录：

```sh
./kotlin test -m protocol-mqtt -m protocol-reader -m device-simulator -m device-runtime
```

真实 Broker 验证见 `../device-simulator/src/test/kotlin/site/addzero/iot/simulation/MessageSimulatorTest.kt`。PostgreSQL 闭环见宿主 `examples/tianjin-assembly/protocol_acceptance.py --protocol mqtt`；必须显式指定隔离测试库的宿主 API，不能把库测试当作入库证明。
