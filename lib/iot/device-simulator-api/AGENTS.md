# 设备模拟契约：Agent 使用指南

## 选择依赖

- 为业务层声明模拟能力、替换模拟引擎或编写测试替身时，仅依赖此模块：`//studio/lib/iot/device-simulator-api`。
- 需要真实协议服务器时，由宿主依赖并装配 [device-simulator](../device-simulator/AGENTS.md)，业务层仍面向本模块接口。
- 当前模块是 JVM 库；模型保持无 Web、数据库、DI 和协议 SDK 依赖，不把它描述为已支持 `commonMain`。

## 公共入口与示例

`SimulationRuntimeMaintenance` 由宿主业务服务实现，用于周期回收与停机清理。
`reap()` 返回本轮标记过期的实例数，`shutdown()` 释放当前宿主持有的运行实例；
Ktor 生命周期模块只消费接口，不需要依赖业务库的固定目录。

公共类型位于 `site.addzero.iot.simulation`；定义见 [DeviceSimulator.kt](src/main/kotlin/site/addzero/iot/simulation/DeviceSimulator.kt) 和 [SimulationConfiguration.kt](src/main/kotlin/site/addzero/iot/simulation/SimulationConfiguration.kt)。

```kotlin
import site.addzero.iot.simulation.DeviceSimulator
import site.addzero.iot.simulation.SimulationConfiguration
import site.addzero.iot.simulation.SimulationPoint

suspend fun exercise(simulator: DeviceSimulator) {
    val protocol = simulator.protocols().first { it.code == "modbus-tcp" }
    val device = simulator.start(SimulationConfiguration(
        protocol = protocol.code,
        points = listOf(SimulationPoint("temperature", protocol.addressExample, 1234)),
    ))
    try {
        println(device.connectionString)
        device.update(mapOf("temperature" to 2345))
    } finally {
        device.stop()
    }
}
```

## 契约与边界

- `protocols()` 返回引擎能力及点位示例；消费方以返回值生成协议选项。
- `start()` 仅在设备可连接后返回 `SimulatedDevice`。失败或取消时，实现负责回收已创建的资源。
- `host` 默认回环地址，`port = 0` 自动分配；使用返回的 `connectionString`，不要猜测实际端口。
- `points` 为 1–500 项，标识和地址分别唯一；构造约束见配置源码。`value` 非空，协议实现进一步校验类型、范围及地址重叠。
- `update()` 的键是属性 `identifier`，不是协议地址；先校验全部修改，再应用。不要在业务层复制协议编解码逻辑。
- OPC UA 可通过 `SimulationAction` 声明原生方法的输入类型、固定输出和点位更新，通过 `SimulationEvent` 声明事件源，运行时使用 `emit(identifier, fields)` 发送事件。其余协议通过点位写入／变化验证宿主动作和条件事件，不伪造协议原生方法。
- `SimulationPoint.writable` 在 S7、Modbus、OPC UA 服务端实施客户端写权限；服务端 `update()` 仍可模拟只读输入变化。Modbus 输入寄存器与离散输入始终只读。
- 持有会话的一方必须在 `finally` 或宿主关闭钩子中调用可挂起、幂等的 `stop()`。`isRunning` 只代表引擎存活，不等于数据已入库。
- 数据持久化、租户权限、HTTP、调度与重启恢复均由宿主实现；契约不能引入这些职责或 SDK 类型。

## 修改与验证

同步检查兄弟模块的实现及消费方，保持所有协议使用同一套契约。测试入口位于实现模块；在包含 `studio/` 与 `./kotlin` 的宿主仓库根目录，按 [实现模块指南](../device-simulator/AGENTS.md) 安装运行环境后执行 `./kotlin test -m device-simulator`。

## 独立服务端点位与客户端验证

`SimulationPoint` 可配置 `name`、`description`、`dataType`、初始 `value` 与 `writable`。`engine.prepare(configuration)` 将 S7 `M0.0`/`Q0.1`/`DB1.DBW0` 等地址规范化，返回的地址可直接传给 DeviceClient；带类型的完整地址与 dataType 必须一致。OPC UA 的 dataType 使用 SDK 类型名（如 Boolean、Int32、UInt16、Double），省略时按初始值推断。

`protocols()` 返回 dataTypes、addressHint 和 templates，界面不得重新维护协议点位表。`device.snapshot()` 读取协议服务端实际存储，包含外部客户端写入；`device.update()` 是服务端改值，不经过客户端写权限，且不会修改持久化初始配置。S7 通过 Snap7 官方资源回调实施逐位写权限；Modbus 使用 j2mod ProcessImage；OPC UA 使用节点 AccessLevel。RTU/ASCII 支持串口及 TCP 两种独立传输，必须分别验收。

验证命令仍是 `./kotlin test -m device-simulator`，新增 `SimulatorReadWriteTest` 对全部已安装协议验证服务端更新、客户端读写、只读拒写及快照。客户端写入 UNKNOWN 必须回读确认，不能自动重试。

MQTT 点位支持独立 writeAddress；MessageSimulationOptions 控制 publishIntervalMillis、qos、retained。公共模型不引用 Broker SDK。缺省 1000ms 周期上报；0 表示仅改值发布。

## 串口与能力发现

`SimulationConfiguration.transport` 显式选择已安装模拟服务声明的传输，空值取协议首选项。RTU/ASCII 默认 `serial`；`SerialSimulationOptions` 配置 `baudRate`、`dataBits`、`parity`、`stopBits`，RTU 要求 8 个数据位。默认 `mode="virtual"` 使用 socat 创建成对 PTY；macOS 使用 `brew install socat`，Linux 安装系统 socat 包。`SimulatorRuntimeOptions.serialBridgeExecutable` 可覆盖可执行路径。库不自行实现串口转发或 Modbus 编解码。

`virtualPortKey` 可配置稳定端点身份，同一身份并发启动会失败，不能接管已有实例。宿主按模拟器身份注入，停止时回收进程和串口链接；重启得到相同连接字符串。虚拟串口是通信和生命周期验收，不能证明物理 RS-485 电气参数、线缆或波特率不匹配的表现。

`SimulationProvider` SPI 通过 `META-INF/services/site.addzero.iot.simulation.SimulationProvider` 注册。提供协议描述、支持传输、SDK 名称和 JVM start 生命周期，并可覆写 prepare 校验。宿主不能复制协议列表；新增适配器依赖成熟 JVM/本机 SDK，通过 ServiceLoader 注册。PLC4X 的 ServiceLoader 只发现采集客户端，不能据此推断存在模拟服务。宿主可以把可用客户端 driverId 与模拟协议求交后展示。

真实测试按协议和服务支持的传输展开；串口安装好 socat 后运行 `./kotlin test -m device-simulator`。`SerialSimulatorTest` 检查显式参数、端点冲突和真实读取；`SimulatorRecoveryTest` 验证稳定串口重建。

物理模式 `mode="physical"` 必须分别提供 `port`（服务端）及 `clientPort`（客户端线缆另一端），两者不得相同。禁止让内置客户端再次打开已由服务器占用的同一个串口。本机物理串口与远端客户端的路径应按实际部署配置；硬件链路不在 PTY 验收范围内。
