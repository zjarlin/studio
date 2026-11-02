# 工业协议读取：Agent 使用指南

## 完整设备能力

- 新的设备运行功能面向 `//studio/lib/biz/iot/device-api` 的 `DeviceClient`，宿主依赖本模块后通过 `DeviceClients.create()` 或 DI 获取。
- `protocols()` 汇总实际 PLC4X ServiceLoader 结果与原生 OPC UA 适配器。协议编码与驱动标识分开，OPC UA 可有多个实现；默认 `opcua` 实现支持 Milo 原生方法及事件。
- `connect(DeviceConnection(...))` 返回可读取、写入、调用和观察的会话，必须在 `finally` 中 `close()`。界面目录来自 SDK，连接建立后用会话 capabilities 判断真实操作能力。
- `ProtocolCatalog.kt` 仅补充示例，不能用示例表决定已安装协议。元数据参数、传输方式及秘密字段标记来自 SDK。
- 传输元数据的局部键必须归一化为 URL 的完整键（如 `serial.baud-rate`、`cotp.remote-rack`），协议参数保留原名；避免前端写入驱动不会读取的局部键或让不同配置层的同名参数互相覆盖。回归见 `AddressEditorCompatibilityTest`。
- 真实读写、方法及订阅验收以独立部署的 ProtoForge 模拟服务配合正式驱动完成；库内单测不代替真实协议联调。

## 选择依赖与入口

- 实际读取设备的 JVM 宿主依赖 `//studio/lib/biz/iot/protocol-reader`。仅声明采集能力的业务层依赖 `//studio/lib/biz/iot/spi-iot-driver`，面向 `site.addzero.iot.polling.DeviceReader`。
- 无框架调用使用 `site.addzero.iot.reader.DeviceReaders.create()`；已有 DI 宿主可注入 `DeviceReader`。不要实例化内部实现或让公共模型引用 PLC4X 类型。
- 本模块只完成单次读取、结果转换和连接释放；周期调度、重试、鉴权、租户、数据库及缓存归宿主。

## 最小使用示例

```kotlin
import site.addzero.iot.polling.PointReading
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import site.addzero.iot.reader.DeviceReaders

suspend fun readTemperature(connectionString: String): List<PointReading> {
    val reader = DeviceReaders.create()
    val config = ReadConfiguration(
        connectionString = connectionString,
        points = listOf(ReadPoint("temperature", "holding-register:1:INT")),
        timeoutMillis = 5000,
    )
    reader.validate(config)
    return reader.read(config)
}
```

本例用于 Modbus 地址。完整离线联调使用独立部署的 ProtoForge 模拟设备，传入其返回地址并匹配点位协议；不要把示例地址直接用于真实设备。

## 调用语义

- `protocols()` 从实际驱动类路径发现支持的协议；界面以返回结果及示例生成配置，不要额外维护一份能力列表。
- `validate()` 只检查驱动及点位语法，不建立连接，成功不代表设备在线。
- `read()` 为挂起调用，每次新建并释放连接。`intervalMillis` 是宿主调度配置，本库不会自动轮询。
- 每个点位读取结果包含 `quality`、`rawValue`、换算后的 `value` 及可选 `error`。只有 `quality == "OK"` 才可作为有效值处理，失败值不能补零。
- 数值换算为 `rawValue * scale + offset`；无换算时保留原始类型。连接失败或超时会抛异常，单点响应或转换失败可返回异常质量；宿主应分别处理并保留协程取消语义。
- 配置范围和标识规则以 [ReadConfiguration.kt](../spi-iot-driver/src/main/kotlin/site/addzero/iot/polling/ReadConfiguration.kt) 为准；协议地址解析交给 PLC4X，不在业务侧复制解析器。

## 修改与验证

- SDK 与驱动版本见 [module.yaml](module.yaml)，实际协议能力来自运行时依赖。升级或扩展驱动应同步核对 ProtoForge 的协议覆盖。
- 保留 [DriverDiscovery.kt](src/main/kotlin/site/addzero/iot/reader/DriverDiscovery.kt) 对编码及字节序服务的类加载器初始化；可执行 JAR 的异步读取依赖它。
- 在包含 `studio/`、`project.yaml`（入口 `./studio/kotlin`）的宿主仓库根目录使用 JDK 21 执行：

```sh
./kotlin test -m protocol-reader
```

真实协议联通执行 `./studio/kotlin test -m protocol-reader`，协议服务器由独立部署的 ProtoForge 提供。修改驱动发现或打包方式还需验证宿主可执行 JAR；不要把地址校验、库测试或读取成功当作设备数据已入库的证据。

客户端写入响应超时返回 `DeviceWriteResult.quality=UNKNOWN`，错误说明要求回读确认，禁止自动重试；超时不能推断为写入未执行。RTU/ASCII 的异常响应可能由 PLC4X 表现为超时，正常读写仍通过相应驱动。

每次操作前检查 SDK 连接状态。已断开的会话必须抛出异常，让 DeviceConnections 失效并由后续采集周期重新连接；不能不断复用失效 S7 会话并只返回 INTERNAL_ERROR。重连只恢复后续读取，不自动重放写入。断线与恢复须由真实模拟器和采集调度共同验收。

MQTT 通过独立 protocol-mqtt（Eclipse Paho）适配器接入统一 DeviceClients 与 DeviceReaders；协议目录返回 driverId=mqtt、subscriptionBased=true。没有 PLC4X MQTT 驱动。DeviceReaders 复用统一会话而不再维护第二套 SDK 读写。原生消息采集消费 DeviceSession.observe，具体时间、质量与指令确认语义见 ../protocol-mqtt/AGENTS.md。

IEC 60870-5-104 使用已安装 PLC4X 驱动原生订阅，目录返回 `driverId=plc4x:iec-60870-5-104`、`subscriptionBased=true`、`operations=[OBSERVE]`。连接例子 `iec-60870-5-104:tcp://127.0.0.1:2404`，点位地址 `1/4001`（公共地址/信息对象地址）。使用 `DeviceSession.observe`，不能调用 `read` 或 `write`；宿主沿用现有订阅采集与重连流程。原生事件的协议地址由适配器转换为配置的属性键，保留事件时间；无效、陈旧、闭锁、溢出和替代质量不能当作 OK 值入库。观察取消时注销消费者并释放订阅句柄；连接关闭、断线或缓冲溢出会终止观察，由宿主重连，不轮询缓存假装在线。真实报文回归位于 `IndustrialSubscriptionTest`。

`DeviceReaders.protocols()` 是旧单次读取接口的目录，不列出订阅型且没有 READ 能力的驱动。需要 IEC104 时使用统一 `DeviceClient` 和 `DeviceSession.observe`；MQTT 的已有单次读取兼容接口仍保留。

串口总线由 SerialDeviceSession 按真实端口统一互斥；每次读取或写入独占 SDK 连接，完成即关闭，不让持续采集与控制重复占有串口。不同 DeviceClients 实例也共享进程级总线互斥，波特率等参数仍由 PLC4X 设置。串口 observe 为轮询，每轮释放端口；写入失败不自动重试。串口并发需在同一主机的真实或虚拟串口上验收。

HTTP JSON 与 MTConnect current 文档采集由 `../protocol-http` 提供，统一装配返回 `driverId=http-json/mtconnect`，支持 READ/OBSERVE（真实 GET 轮询）。HTTP 例子 `http-json:http://127.0.0.1:8080`，点位 `/sensor#/temperature`；MTConnect 例子 `mtconnect:http://127.0.0.1:5000`，点位 `/current#demo-machine/position:DOUBLE`。文档、时间、类型、超时及坏质量边界见该模块 AGENTS.md；不使用 PLC4X 的不存在驱动，也不复用平台推送 API 冒充设备轮询。

CoAP JSON 由 `../protocol-coap` 的 Eclipse Californium 适配提供，driverId=coap；`coap://127.0.0.1:5683` 配 `/sensor/temperature#/value`，支持 UDP READ 与真实 GET 轮询观察。超时取消、质量和许可边界见该模块 AGENTS.md；当前不提供 DTLS、原生 Observe 或写入。

BACnet/IP 由 `../protocol-bacnet` 的 BACnet4J 适配提供，driverId=bacnet；`bacnet:udp://127.0.0.1:47808` 配 `analog-input:1/present-value`，支持 IPv4 UDP 单播 READ 与真实轮询 OBSERVE。点位错误返回坏质量空值，通信超时抛出异常；配置、生命周期和 GPL 许可边界见该模块 AGENTS.md。当前不提供 COV、发现、写入、BBMD 或跨网络路由。

FINS 由 `../protocol-fins` 提供有限原生读取，driverId=fins；`fins:tcp://127.0.0.1:9600` 配 `DM100:FLOAT32`，同时支持单网络 UDP 和位点。READ/轮询 OBSERVE、节点协商、字序和失联关闭语义见该模块 AGENTS.md；这是 Kotlin/JDK 实现，不得声称为第三方完整 SDK，也不声明写入、跨网络路由或硬件合规。

DL/T 645-2007 由 `../protocol-dlt645` 提供有限原生透明 TCP 读取，driverId=dlt645；`dlt645:tcp://127.0.0.1:37120?meter-address=000000000001` 配 `02010100`。READ/真实轮询 OBSERVE，固定 DI 对应标准单位。配置、坏质量空值、取消和失联关闭语义见该模块 AGENTS.md；不支持串口、1997、写入、后续帧或广播发现。

MEWTOCOL 由 `../protocol-mewtocol` 提供有限原生读取，driverId=mewtocol；`mewtocol:tcp://127.0.0.1:2049?station=1` 配 `DT100:FLOAT32`，同时支持 DT/LD/FL 字区与 X/Y/R/T/C/L 触点。READ/轮询 OBSERVE、字序、坏质量空值与失联关闭语义见该模块 AGENTS.md；这是 Kotlin/JDK 实现，不得声称为第三方完整 SDK，也不声明写入、强制置位、串口或硬件合规。WR 区不是 RDD 可读区，配置时必须拒绝。

CJ/T 188 水气表由 `../protocol-cjt188` 适配，复用 Fox-tech 核心帧库；`cjt188:tcp://127.0.0.1:37121?meter-address=00000000000001&meter-type=16` 配 `901F/total-volume`。支持当前数据块单次读取与真实轮询，错误值保持为空；单位、表内时间、状态字及具体边界见该模块 AGENTS.md。

## 多端读数一致性比对

- `ConsistencyProbe.compare(ProbeSpec, dicsBaseUrl?)` 对同一批 Modbus 点位做逐点多端比对，读端为：
  `modbus-raw`（本模块直接收发 MBAP 帧，不经平台代码）、`iot-platform`（PLC4X 协议栈）、以及可选的
  `dics`（DICS 后台 `/api/v1/net-tools` 的 HTTP + WebSocket 通道，走 DICS 自己的传输层）。
- 点位用 `ProbePoint(identifier, functionCode, address)` 描述，`address` 是 **0 基 PDU 偏移**；
  平台读端会根据 `registerBase`（默认 1）换算成 PLC4X 的 1 基显示编号。真实设备地址请对照
  `../impl-iot-modbus` 与 okmy_dics 的寄存器说明文档，不要按 40001 显示值直接填。
- 报告的每一行代表「同一设备点位的多端读数」，只有全部读端 `OK` 且数值相同才算 `一致`；
  任何一端缺失都记为 `缺读数`，禁止用单端读数冒充一致。
- 命令行入口：`site.addzero.iot.reader.ConsistencyCli <host> <port> <unitId> <fc:addr,...> [dicsBaseUrl]`。
- 测试：`./kotlin test -m protocol-reader`。`ConsistencyDicsLiveTest` 只在探测到本机 DICS 后台时才执行，
  没有 DICS 时自动跳过，不能因为跳过就宣称三方联调完成。
