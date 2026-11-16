// 别名来源与各应用的 `vite.config.ts` / `tsconfig.json` 一致；换宿主只需换这张表。
// 顺序有意义：字符串前缀相同的别名必须长的在前（`@iot-alert/` 先于 `@iot/`），
// 否则 `@iot-alert/...` 会被 `@iot/` 抢先匹配成 `iot-alert/...` 的相对路径。
export const DEFAULT_ALIASES = [
  // 功能包源码别名（一个功能一个包）
  ['@iot-alert/', 'studio/packages/biz/iot-alert/src/'],
  ['@iot-rule/', 'studio/packages/biz/iot-rule/src/'],
  ['@iot-assembly/', 'studio/packages/biz/iot-assembly/src/'],
  ['@iot-overview/', 'studio/packages/biz/iot-overview/src/'],
  ['@iot-driver/', 'studio/packages/biz/iot-driver/src/'],
  ['@iot-workorder/', 'studio/packages/biz/iot-workorder/src/'],
  ['@iot-data/', 'studio/packages/biz/iot-data/src/'],
  ['@iot/', 'studio/packages/biz/iot/src/'],
  ['@scada/', 'studio/packages/biz/scada-ui/src/'],
  // 共享层
  ['@ui-kit/', 'studio/packages/common/ui-kit/src/'],
  ['@zjarlin/system-api/', 'studio/packages/system/system-api/src/'],
  ['@zjarlin/online-openapi-ui/', 'studio/packages/common/online-openapi/src/'],
  ['@zjarlin/online-openapi-ui', 'studio/packages/common/online-openapi/src/index.ts'],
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
  ['@scada/', '@zjarlin/scada-ui']
]
