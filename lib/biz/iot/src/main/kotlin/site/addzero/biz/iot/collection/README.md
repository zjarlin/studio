# 配置驱动设备采集

设备连接继续使用 `iot_driver_binding` CRUD；`configuration.transport = POLLING` 时保存 `connectionString`、`intervalMillis`、`timeoutMillis` 和 `points`。每个点位配置 `identifier`、协议 `address`、`scale`、`offset`、`unit`。保存时校验实际安装的协议驱动、点位地址和设备存在性。

宿主生命周期调用 `CollectionRuntime.tick()`，PostgreSQL advisory lock 防止多个实例重复轮询，持久化的下次执行时间在重启后仍生效。最多四个并发读取，每次批量读取后释放设备连接；失败退避至至少配置周期、最多额外 60 秒。禁用、删除或配置变化会阻止旧采集结果写入。

`iot_telemetry` 按 UTC 月份分区，保存原值、换算值、质量码和采样时间；`iot_telemetry_latest` 保存每个连接点位的最近结果。设备沿用现有全局目录，连接配置和遥测查询强制绑定当前租户并限制时间范围和数量。已有 `iot_device_data` 历史保留不变；新的采集界面查询分区时序表。采集异常只更新状态，不伪造有效数值。
