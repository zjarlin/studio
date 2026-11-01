# @platform/iot-workorder-ui

IoT 运维工单的前端唯一实现：保养、维修、巡检、故障上报，以及共享的工单列表 / 表单 / 详情 / 附件组件。

- 来源：原 `packages/iot/src/views/iot/workorder` 与 `packages/iot/src/api/iot/{workorder,faultReport}`。
- 归属：`studio/packages/iot-workorder`，一个包 = 一份 `pages.ts`，宿主按需要依赖。
- 后端对应模块：`studio/lib/biz/iot` 的 `maintenance` / `inspection` / `repair` / `workorder`。
- 只依赖 `vue` / `element-plus` / 宿主注入的 `@`（axios、formatTime）与包内 `@iot-workorder/*` 别名。
