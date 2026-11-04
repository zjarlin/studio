# @platform/iot-workorder-ui

IoT 运维工单的前端唯一实现：保养、维修、巡检、故障上报，以及共享的工单列表 / 表单 / 详情 / 附件组件。

- 来源：迁移前位于 `packages/iot/src/views/iot/workorder` 与 `packages/iot/src/api/iot/{workorder,faultReport}`，现为 `packages/biz/iot-workorder`。
- 归属：`studio/packages/biz/iot-workorder`，一个包 = 一份 `pages.ts`，宿主按需要依赖。
- 后端对应模块：`studio/lib/biz/iot-workorder`（包名沿用 `site.addzero.biz.iot.*`）；
  不需要工单的应用不依赖该模块，页面包同理不接入。
- 只依赖 `vue` / `element-plus` / 宿主注入的 `@`（axios、formatTime）与包内 `@iot-workorder/*` 别名。
- 宿主接入：`vite.config.ts` 配 `@iot-workorder` 别名，并 `import { pages as workorderPages } from '@iot-workorder-pages'`；
  iot-platform 直接 glob `studio/packages/*/*/pages.ts` 自动带上，water-treatment 不接入。
