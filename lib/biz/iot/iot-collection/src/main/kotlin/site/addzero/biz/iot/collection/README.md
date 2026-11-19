# 采集配置与历史查询

设备连接继续使用 `iot_driver_binding` CRUD；`configuration.transport = POLLING` 时保存 `connectionString`、`intervalMillis`、`timeoutMillis` 和 `points`。每个点位配置 `identifier`、协议 `address`、`scale`、`offset`、`unit`。保存时校验实际安装的协议驱动、点位地址和设备存在性。

## 运行时归属（重要）

轮询采集的**唯一实现**是 `iot-assembly` 的 `AssemblyRuntime`（实现 `DeviceCollectionRuntime`，由宿主 `CollectionStarter` 调度）。本模块原有的 `CollectionRuntime`/`CollectionStore`/`TelemetryWriter` 全仓无调用方，已删除；不要再在这里重建采集循环。

装配运行时把采样写入 `iot_aggregate_telemetry`（历史，按月分区）与 `iot_aggregate_latest`（最新值），采集状态写 `iot_connection_collection_state`。`iot_telemetry`/`iot_telemetry_latest` 仅作为迁移期审计与旧绑定兼容，由推送接入双写保留。

## 本模块保留的能力

- `CollectionQueryService`：旧绑定的采集状态与遥测历史查询，强制绑定当前租户，时间窗不超过 31 天。
- `CollectionPreviewService`：连接配置的试读，错误统一转成业务异常，避免把连接串里的凭据回显到前端。
