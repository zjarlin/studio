# 业务模块

`iot`、`iot-driver`、`iot-workorder`、`report`、`scada` 和 `site` 提供物联网业务能力；数据隔离维度只有租户，不再有业务项目。用户、租户、文件、消息等系统能力统一依赖 `studio/lib/system/*`。

`iot` 既是模块（`module.yaml` + `src/`），也是协议与驱动的容器：`device-api`、`device-runtime`、`thing-model`、`spi-iot-driver`、`protocol-*`、`impl-iot-*` 都在 `lib/biz/iot/<name>` 下平级存在。IoT 业务与协议驱动由同一个宿主一起引入，因此不再拆到 `lib/common/iot`。
