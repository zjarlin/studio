# IoT Ktor Starter

该模块封装 IoT 宿主的 Ktor 生命周期与 Koin 装配：

- `CollectionStarter` 在应用启动后运行 `DeviceCollectionRuntime`，停机时取消采集协程。
- `SimulationStarter` 按配置周期回收模拟器实例，停机时关闭运行中的模拟器。
- `IotKtorModule` 将 `DeviceSimulator` SPI 绑定为 Koin 单例。

宿主依赖 `//studio/lib/iot/impl-iot-ktor`，并提供 `DeviceCollectionRuntime` 与
`SimulationRuntimeMaintenance` 的 Koin 实现。现有业务模块中的 `AssemblyRuntime` 与
`SimulatorService` 实现这两个接口；启动器不再固定依赖某个宿主的业务目录。
模块自带安全默认值，无需修改 CLI 生成的
`common.yaml`。部署环境可按需使用模块专属环境变量覆盖：

```shell
IOT_COLLECTION_ENABLED=true
IOT_COLLECTION_RETRY_DELAY_MILLIS=1000
IOT_SIMULATOR_ENABLED=true
IOT_SIMULATOR_REAP_INTERVAL_MILLIS=5000
IOT_SIMULATOR_SERIAL_BRIDGE=socat
```

如果需要由应用配置中心管理，也可以显式提供同名的 `app.collection.*` 与 `app.simulator.*`
配置；优先级为环境变量、应用配置、模块默认值。

数据库未启用时，两组运行时都不会启动。
