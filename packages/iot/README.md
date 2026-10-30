# IoT 页面包

产品与设备（单入口「左产品、右设备」）、告警配置与记录、规则引擎与数据流转、场景联动、
插件/驱动、装配与运行、接入映射、工单（故障/维修/保养/巡检）与 IoT 首页的唯一实现。

- 页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单 `component` 装配；
- 组件路径与后端菜单保持一致：`iot/...`、`generated/IotProduct/index`、`generated/IotDevice/index`；
- 包内引用统一走 `@iot/*` 别名（指向本包 `src`），宿主服务（`@/config/axios`、`@/utils/*`、`@/store/*`）仍用 `@/`；
- 只被 IoT 使用的宿主件（`DetailWorkspacePanel`、`asset-tree`、`iotDriverHealth`）已随包下沉，避免第二份副本。

业务后端在 `studio/lib/biz/iot`，驱动 SPI 与协议实现在 `studio/lib/iot/*`；前端不再维护第二套实现。
