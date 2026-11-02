# IoT Ktor Starter 使用指南

## 职责边界

本模块封装 IoT 运行时的 Ktor 生命周期和配置读取。业务聚合和采集算法由宿主选择的业务库提供；本模块不依赖业务目录。设备模拟器不在此模块内，统一由独立部署的 ProtoForge 承担，应用不再装配内置模拟协议服务器。

## 依赖入口

宿主在 `module.yaml` 依赖 `//studio/lib/biz/iot/impl-iot-ktor`。模块依赖中性的 `device-runtime`、应用 starter、数据库 starter 和 Koin。
宿主还须装配实现 `DeviceCollectionRuntime` 的业务库。
现有 `AssemblyRuntime` 通过 `@Single` 自动绑定接口，不需要手工维护注册表。

## 配置

- `IOT_COLLECTION_ENABLED`：轮询采集总开关，默认 `true`。
- `IOT_PUSH_INGESTION_ENABLED`：推送/订阅型接入总开关（MQTT 等），独立于轮询采集，默认 `true`。
- `IOT_COLLECTION_RETRY_DELAY_MILLIS`：采集运行时异常后的重试间隔，默认 `1000`。

模块不要求修改宿主 `common.yaml`，也提供可选的应用配置键 `app.collection.*`、
`app.pushIngestion.*`。覆盖优先级为环境变量、应用配置、模块默认值。
轮询与推送是两个独立的运行时 SPI（`DeviceCollectionRuntime` / `DevicePushRuntime`），
关闭 `IOT_COLLECTION_ENABLED` 不会停止推送接入。

数据库未启用时，采集生命周期不会启动。

## 生命周期与错误处理

启动器等待 `ApplicationStarted` 后创建受控协程，并在 `ApplicationStopping` 取消。采集循环捕获单次运行异常后按重试间隔继续。

## 验证

在仓库根目录执行：

```shell
./kotlin test -m impl-iot-ktor
./kotlin build -m iot-app
```
