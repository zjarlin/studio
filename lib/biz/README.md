# 业务模块

`iot`、`iot-driver` 和 `scada` 提供物联网业务能力；数据隔离维度只有租户，不再有业务项目。用户、租户、文件、消息等系统能力统一依赖 `studio/lib/system/*`。

`lib/biz/site`（官网）与 `lib/biz/iot-workorder`（工单/巡检/保养）已于 2026-11-13 整体删除：它们的实体、DTO、Controller 全靠编译期生成器在构建期产出，生成链退役后没有任何可编译的来源。工单类页面改为只读 `runtime_resource` 资源（见 `backend/src/main/resources/db/migration` 的运维资源迁移）。

`iot` 既是模块（`module.yaml` + `src/`），也是协议与驱动的容器：`device-api`、`device-runtime`、`thing-model`、`spi-iot-driver`、`protocol-*`、`impl-iot-*` 都在 `lib/biz/iot/<name>` 下平级存在。IoT 业务与协议驱动由同一个宿主一起引入，因此不再拆到 `lib/common/iot`。
