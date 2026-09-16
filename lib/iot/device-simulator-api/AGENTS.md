# 设备模拟契约：Agent 使用指南

## 选择依赖

- 为业务层声明模拟能力、替换模拟引擎或编写测试替身时，仅依赖此模块：`//studio/lib/iot/device-simulator-api`。
- 需要真实协议服务器时，由宿主依赖并装配 [device-simulator](../device-simulator/AGENTS.md)，业务层仍面向本模块接口。
- 当前模块是 JVM 库；模型保持无 Web、数据库、DI 和协议 SDK 依赖，不把它描述为已支持 `commonMain`。

## 公共入口与示例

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

`protocols()` 返回 dataTypes、addressHint 和 templates，界面不得重新维护协议点位表。`device.snapshot()` 读取协议服务端实际存储，包含外部客户端写入；`device.update()` 是服务端改值，不经过客户端写权限，且不会修改持久化初始配置。S7 通过 Snap7 官方资源回调实施逐位写权限；Modbus 使用 PyModbus action；OPC UA 使用节点 AccessLevel。RTU/ASCII 仍为 TCP 帧传输，不是虚拟串口。

验证命令仍是 `IOT_SIMULATOR_PYTHON=... ./kotlin test -m device-simulator`，新增 `SimulatorReadWriteTest` 对全部五种协议验证服务端更新、客户端读写、只读拒写及快照。客户端写入 UNKNOWN 必须回读确认，不能自动重试。
