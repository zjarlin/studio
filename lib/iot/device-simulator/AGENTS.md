# 设备模拟引擎：Agent 使用指南

## 接入与职责

- 在宿主 `module.yaml` 中添加 `//studio/lib/iot/device-simulator`；本模块导出 [device-simulator-api](../device-simulator-api/AGENTS.md)。仅需要接口的模块直接依赖 API 模块。
- 通过 `site.addzero.iot.simulation.DeviceSimulators.create(options)` 获取 `DeviceSimulator`，无需启动业务应用或 DI 容器。完整生命周期示例见 [README.md](README.md)。
- JVM 外观统一管理协议服务器；底层直接复用 PyModbus、Snap7、asyncua。禁止自行实现报文、校验和、握手或用假响应替代实际服务器。
- 宿主负责配置持久化、访问控制、调度、采集与入库；不要把 HTTP、数据库或宿主业务依赖引入此模块。

## 运行环境与调用

以下命令均在包含 `studio/`、`project.yaml` 和 `./kotlin` 的宿主仓库根目录执行，构建使用 JDK 21。

```sh
bash studio/lib/iot/device-simulator/scripts/setup-runtime.sh
export IOT_SIMULATOR_PYTHON="$PWD/studio/lib/iot/device-simulator/build/runtime/bin/python"
```

- 安装脚本将 [requirements.txt](requirements.txt) 的固定 SDK 版本安装到独立环境；优先使用 `uv`，否则使用 `python3 -m venv`。依赖版本和支持范围以 [README.md](README.md) 为准。
- 独立调用方显式传入 `SimulatorRuntimeOptions(executable = ...)`。工厂默认使用 `python3`，不会自动读取 `IOT_SIMULATOR_PYTHON`；上述环境变量由示例宿主适配层及集成测试读取。
- Python worker 随 JAR 资源分发，解释器及 SDK 需要单独安装；不要在应用启动或每次模拟时下载安装包。
- `protocols()` 提供协议、点位地址和初值示例。`start(config)` 返回已就绪的会话；将其 `connectionString` 原样交给 [protocol-reader](../protocol-reader/AGENTS.md)。
- 使用 `device.update(mapOf("属性标识" to 新值))` 改值，保持原始类型和数组长度；这只更新运行中的设备，不会保存宿主配置。
- OPC UA 支持配置原生方法与事件源，`device.emit()` 的原生 BaseEvent 字段为 `Message`、`Severity`、`SourceName`；方法声明固定输出及点位修改。无原生事件的协议由点位变化触发宿主条件事件。
- 使用 `try/finally` 调用 `device.stop()`，宿主关闭时也应回收全部会话。不要直接访问内部 worker 或依赖控制进程的 JSONL 格式。

## 协议限制与失败处理

- 支持 `modbus-tcp`、`modbus-rtu`、`modbus-ascii`、`s7`、`opcua`。RTU/ASCII 使用各自帧格式通过 TCP 通信，不会创建物理或虚拟串口。
- S7 返回 `s7:cotp://...`；不要改写为 `s7:tcp://...`。支持的存储区和类型见 README。
- OPC UA 返回测试端点所需的匿名、无加密连接参数；不要将这些参数当作生产设备的安全配置模板。
- `port = 0` 每次启动可得到不同端口，应重新使用返回地址；默认回环监听。范围、点位重叠和数据类型校验交给引擎处理。
- 参数或改值校验失败会抛出异常；缺少 Python/SDK、端口占用和启动超时不能报告为启动成功。启动失败或取消必须释放子进程；非法批量改值不能先修改其中的合法项。

## 实现定位与验证

- [SimulatorRuntimeOptions.kt](src/main/kotlin/site/addzero/iot/simulation/SimulatorRuntimeOptions.kt)：公共工厂与运行参数。
- [ProcessSimulator.kt](src/main/kotlin/site/addzero/iot/simulation/ProcessSimulator.kt)、[WorkerSession.kt](src/main/kotlin/site/addzero/iot/simulation/WorkerSession.kt)：启动、控制及资源回收。
- [协议适配目录](src/main/resources/simulator/device_simulator/README.md)：成熟 SDK 的薄适配；新增资源同步登记 `src/main/resources/simulator/files.list`。
- [DeviceSimulatorIntegrationTest.kt](src/test/kotlin/site/addzero/iot/simulation/DeviceSimulatorIntegrationTest.kt)：实际 PLC4X 读值、更新、端口冲突、取消和停止释放验证。

```sh
./kotlin test -m device-simulator
```

先设置上面的 `IOT_SIMULATOR_PYTHON` 再执行。未设置时，依赖外部引擎的测试会跳过，不能据此宣称协议联通。新增采集协议时同步补齐模拟协议，协议集合必须通过与 `DeviceReaders` 的一致性测试。修改 worker 打包或 SDK 版本后还需验证宿主可执行 JAR 中的真实读取；库测试不等于入库或部署验证。

## 独立服务端点位与客户端验证

`SimulationPoint` 可配置 `name`、`description`、`dataType`、初始 `value` 与 `writable`。`engine.prepare(configuration)` 将 S7 `M0.0`/`Q0.1`/`DB1.DBW0` 等地址规范化，返回的地址可直接传给 DeviceClient；带类型的完整地址与 dataType 必须一致。OPC UA 的 dataType 使用 SDK 类型名（如 Boolean、Int32、UInt16、Double），省略时按初始值推断。

`protocols()` 返回 dataTypes、addressHint 和 templates，界面不得重新维护协议点位表。`device.snapshot()` 读取协议服务端实际存储，包含外部客户端写入；`device.update()` 是服务端改值，不经过客户端写权限，且不会修改持久化初始配置。S7 通过 Snap7 官方资源回调实施逐位写权限；Modbus 使用 PyModbus action；OPC UA 使用节点 AccessLevel。RTU/ASCII 仍为 TCP 帧传输，不是虚拟串口。

验证命令仍是 `IOT_SIMULATOR_PYTHON=... ./kotlin test -m device-simulator`，新增 `SimulatorReadWriteTest` 对全部五种协议验证服务端更新、客户端读写、只读拒写及快照。客户端写入 UNKNOWN 必须回读确认，不能自动重试。

S7 位读取回调返回原内存字节，由 Snap7 按请求位偏移取值；不能先转换成 0/1，否则 Q0.1、M0.3 等非零位偏移会被再次掩码成 false。回归必须包含 M/I/Q/DB 的非零位初值、批量读取与写后回读，不能只断言 quality 或服务端 snapshot。

`SimulatorRecoveryTest` 仅在测试依赖中引入 device-runtime，通过五种真实协议验证共享采集会话在服务停止后记录坏质量、同端口重新启动后恢复读取；模拟器生产模块仍不依赖设备装配或宿主调度。
