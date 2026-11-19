# iot-thing

负责 IoT thing 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

## 物模型 legacy 说明

`IotThingModelController` 的 `/iot/thing-model` 路由是**遗留只读接口**：旧的一行一属性物模型
（`IotThingPropertySpec`/`IotThingEventSpec` 的 spec 列已由迁移掏空）不再承载新语义。

- 新物模型的读写统一走 `/{product|device}/assembly/models` 的 WoT Thing Model 文档接口。
- 旧路由仅保留 GET/PAGE/SIMPLE_LIST/LIST_BY_CONDITION 供历史数据与审计查询，写入操作已关闭，
  响应带 `Deprecation: true` 与 `X-IoT-Thing-Model-Legacy` 头。
- `IotThingModel` 实体仍被产品/设备关联（`ThingModelMerge`）使用，不可整体删除。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-thing`。

