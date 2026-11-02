# IoT Ktor Starter

该模块封装 IoT 宿主的 Ktor 生命周期与 Koin 装配：

- `CollectionStarter` 在应用启动后运行 `DeviceCollectionRuntime`，停机时取消采集协程。

宿主依赖 `//studio/lib/biz/iot/impl-iot-ktor`，并提供 `DeviceCollectionRuntime` 的 Koin 实现。
现有业务模块中的 `AssemblyRuntime` 实现该接口；启动器不再固定依赖某个宿主的业务目录。
设备模拟器统一由独立部署的 ProtoForge 承担，本模块不装配内置模拟协议服务器。
模块自带安全默认值，无需修改 CLI 生成的
`common.yaml`。部署环境可按需使用模块专属环境变量覆盖：

```shell
IOT_COLLECTION_ENABLED=true
IOT_COLLECTION_RETRY_DELAY_MILLIS=1000
```

如果需要由应用配置中心管理，也可以显式提供同名的 `app.collection.*` 配置；
优先级为环境变量、应用配置、模块默认值。

数据库未启用时，采集运行时不会启动。
