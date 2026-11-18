// 别名来源与各应用的 `vite.config.ts` / `tsconfig.json` 一致；换宿主只需换这张表。
// 顺序有意义：字符串前缀相同的别名必须长的在前（`@iot-alert/` 先于 `@iot/`），
// 否则 `@iot-alert/...` 会被 `@iot/` 抢先匹配成 `iot-alert/...` 的相对路径。
export const DEFAULT_ALIASES = [
  // 功能包源码别名（一个功能一个包）
  ['@iot-alert/', 'studio/packages/biz/iot-alert/frontend/'],
  ['@iot-rule/', 'studio/packages/biz/iot-rule/frontend/'],
  ['@iot-assembly/', 'studio/packages/biz/iot-assembly/frontend/'],
  ['@iot-overview/', 'studio/packages/biz/iot-overview/frontend/'],
  ['@iot-driver/', 'studio/packages/biz/iot-driver/frontend/'],
  ['@iot-workorder/', 'studio/packages/biz/iot-workorder/frontend/'],
  ['@iot-data/', 'studio/packages/biz/iot-data/frontend/'],
  ['@iot/', 'studio/packages/biz/iot/frontend/'],
  // 组态功能包：11 个能力包在前、装配壳 `@scada/` 在最后（前缀相同的必须长的在前）。
  ['@scada-kernel/', 'studio/packages/biz/scada-kernel/frontend/'],
  ['@scada-host/', 'studio/packages/biz/scada-host/frontend/'],
  ['@scada-widgets/', 'studio/packages/biz/scada-widgets/frontend/'],
  ['@scada-symbols/', 'studio/packages/biz/scada-symbols/frontend/'],
  ['@scada-fbd/', 'studio/packages/biz/scada-fbd/frontend/'],
  ['@scada-cad/', 'studio/packages/biz/scada-cad/frontend/'],
  ['@scada-editor/', 'studio/packages/biz/scada-editor/frontend/'],
  ['@scada-agent/', 'studio/packages/biz/scada-agent/frontend/'],
  ['@scada-3d/', 'studio/packages/biz/scada-3d/frontend/'],
  ['@scada-flow/', 'studio/packages/biz/scada-flow/frontend/'],
  ['@scada-runtime/', 'studio/packages/biz/scada-runtime/frontend/'],
  ['@scada/', 'studio/packages/biz/scada-ui/frontend/'],
  // 平台源码浅别名：组态各包按它引用画布内核与页面助手端口。
  ['@canvas-kernel/', 'studio/packages/common/canvas-kernel/frontend/'],
  // 无尾斜杠的精确别名：`scada-agent` 写的是 `import { usePageAgent } from '@page-agent'`。
  // 只给 `@page-agent/` 会让这条被当成「没声明依赖的裸包」——门禁与宿主 vite/tsconfig 必须一致，
  // 那两处本来就是「精确 + 通配」两条。
  ['@page-agent/', 'studio/packages/common/page-agent/'],
  ['@page-agent', 'studio/packages/common/page-agent'],
  // 共享层
  ['@ui-kit/', 'studio/packages/common/ui-kit/frontend/'],
  ['@zjarlin/system-api/', 'studio/packages/system/system-api/frontend/'],
  ['@zjarlin/online-openapi-ui/', 'studio/packages/common/online-openapi/frontend/'],
  ['@zjarlin/online-openapi-ui', 'studio/packages/common/online-openapi/frontend/index.ts'],
  ['@studio/', 'studio/packages/'],
  // 宿主
  ['@/', 'ui/src/']
]

/** 包名 -> 源码别名前缀，用于「用了别人的别名却没声明依赖」。 */
export const PACKAGE_PROVIDERS = [
  ['@studio/common/devtools/', '@zjarlin/devtools'],
  ['@studio/common/element-picker/', '@zjarlin/element-picker'],
  ['@zjarlin/devtools/', '@zjarlin/devtools'],
  ['@zjarlin/element-picker/', '@zjarlin/element-picker'],
  ['@ui-kit/', '@zjarlin/ui-kit'],
  ['@zjarlin/system-api/', '@zjarlin/system-api'],
  ['@zjarlin/online-openapi-ui/', '@zjarlin/online-openapi-ui'],
  ['@zjarlin/online-openapi-ui', '@zjarlin/online-openapi-ui'],
  ['@iot-alert/', '@zjarlin/iot-alert-ui'],
  ['@iot-rule/', '@zjarlin/iot-rule-ui'],
  ['@iot-assembly/', '@zjarlin/iot-assembly-ui'],
  ['@iot-overview/', '@zjarlin/iot-overview-ui'],
  ['@iot-driver/', '@zjarlin/iot-driver-ui'],
  ['@iot-workorder/', '@zjarlin/iot-workorder-ui'],
  ['@iot-data/', '@zjarlin/iot-data-ui'],
  ['@iot/', '@zjarlin/iot-ui'],
  ['@scada-kernel/', '@zjarlin/scada-kernel'],
  ['@scada-host/', '@zjarlin/scada-host'],
  ['@scada-widgets/', '@zjarlin/scada-widgets'],
  ['@scada-symbols/', '@zjarlin/scada-symbols'],
  ['@scada-fbd/', '@zjarlin/scada-fbd'],
  ['@scada-cad/', '@zjarlin/scada-cad'],
  ['@scada-editor/', '@zjarlin/scada-editor'],
  ['@scada-agent/', '@zjarlin/scada-agent'],
  ['@scada-3d/', '@zjarlin/scada-3d'],
  ['@scada-flow/', '@zjarlin/scada-flow'],
  ['@scada-runtime/', '@zjarlin/scada-runtime'],
  ['@scada/', '@zjarlin/scada-ui'],
  ['@canvas-kernel/', '@zjarlin/canvas-kernel'],
  ['@page-agent/', '@zjarlin/page-agent']
]
