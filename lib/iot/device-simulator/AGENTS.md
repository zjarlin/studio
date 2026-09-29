# 设备模拟引擎：Agent 使用指南

## 依赖与边界

- 宿主 `module.yaml` 引入 `//studio/lib/iot/device-simulator`；仅使用模型时引入 `//studio/lib/iot/device-simulator-api`。未发布模块，不要虚构 Maven 坐标。
- 运行于 JDK 21。Modbus 使用 j2mod，OPC UA 使用 Eclipse Milo，MQTT 使用 Moquette/Paho，S7 使用 Snap7/JNA。具体锁定版本见 module.yaml 与 README。
- 不实现报文、校验和、握手、协议客户端或 Broker。适配器仅负责 SDK 生命周期、存储区/节点/消息映射与权限。
- 宿主负责鉴权、配置持久化、采集调度、数据入库；库内不得引入 HTTP 或数据库业务。

## 公共 API

`DeviceSimulators.create(SimulatorRuntimeOptions())` 返回 `DeviceSimulator`。调用 `protocols()` 获取安装目录，`prepare(config)` 规范化地址，再调用 `start(config)` 获得 `SimulatedDevice`。最小可执行调用顺序见 README 的 Kotlin 示例。

- `connectionString` 是实际就绪端点，将其原样传给 protocol-reader 的 `DeviceClients`，端口为 0 时每次启动会变化。
- `update(Map<identifier, value>)` 修改服务端存储，先校验整批再应用；保持原始类型及数组形状，不保存宿主配置。
- `snapshot()` 获取实际存储，必须包含外部客户端写入。
- `emit(identifier, fields)` 发送已声明 OPC UA 事件；支持 Message、Severity（0..1000）、SourceName。其他协议拒绝原生事件。
- `stop()` 幂等释放服务、会话及本机资源，务必放在 finally；宿主关闭也必须回收。
- SDK 类不出现在公共 API 模型中。实现类使用 internal，SPI Provider 是 ServiceLoader 入口。

## 部署与平台

不安装 Python、pip 或 venv，不启动 Python 子进程。不要恢复 `IOT_SIMULATOR_PYTHON` 或 `SimulatorRuntimeOptions.executable`；它们已移除。

S7 本机库打包在 `src/main/resources/native`，由 JNA 解压加载，运行时不下载。支持范围和来源见该目录 README；未打包的平台必须明确失败，不能假装服务可用。升级二进制需更新 manifest.json 的源链接及 SHA-256，保留 LGPL 文本和源码获取说明。

RTU/ASCII 首选 serial。`SerialSimulationOptions` 设置 baudRate/dataBits/parity/stopBits，RTU 要求 8 数据位。virtual 模式调用 `socat` 创建成对 PTY（macOS: `brew install socat`；Linux 安装系统包），可通过 `SimulatorRuntimeOptions.serialBridgeExecutable` 指定路径。physical 模式分别设置服务端 port 和客户端 clientPort，必须是线缆两端，不能占用同一串口。虚拟 PTY 不证明 RS-485 电气或线缆正确。

virtualPortKey 提供稳定端点身份，重复启动应报占用且不能清理别人的端口。宿主按实例 ID 注入。TCP 帧传输与串口是两种能力，均需测试。S7 使用 `s7:cotp://`；MQTT 指令主题必须与遥测主题分离，Broker 回执不是设备执行确认，保留消息不能当新鲜数据。

## 实现导航

- InstalledSimulator：ServiceLoader 发现、目录校验和取消清理。
- registers：j2mod ProcessImage、SDK transport 与请求处理，SocketSerialConnection 仅把 TCP 字节流交给 ASCII SDK。
- serial：socat 进程和路径所有权，不实现串口协议。
- memory：Snap7 C ABI、逐位写授权和存储。BOOL 读取回调返回原始字节，Snap7 自行提取位偏移。
- nodes：Milo 节点、数据变化订阅、方法、事件和类型校验。
- messages：Moquette Broker 与 Paho 虚拟设备；禁用第三方遥测及磁盘持久化，消息队列不能吞掉突发采样。

新增协议在 `META-INF/services/site.addzero.iot.simulation.SimulationProvider` 注册；实现提供 protocols、prepare、start。不要维护另一份 UI/数据库协议列表。

## 验证

在包含 studio、project.yaml、kotlin 的宿主根目录执行：

```sh
./kotlin test -m device-simulator -m protocol-reader -m protocol-opcua
./kotlin package -m iot-app -f executable-jar
```

测试无 Python 条件跳过。DeviceSimulatorIntegrationTest 覆盖每个协议/传输的真实初值、更新、写入、停止；SimulatorReadWriteTest 覆盖只读权限及 S7 非零位；SerialSimulatorTest 覆盖稳定端点、串口参数和采集/控制互斥；MessageSimulatorTest 覆盖保留、过期、突发与断线；NativeCapabilitiesTest 覆盖 OPC UA 方法/事件/订阅；IndustrialNodeSimulatorTest 验证 PLC4X OPC UA 与 Milo 服务端证书、端点匹配。最终还需验证可执行 JAR、宿主 API、正常调度与 PostgreSQL 入库，不能用库测试替代。
