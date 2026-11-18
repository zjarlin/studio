// 规则功能切片的公开入口（SPI）。
//
// 规则引擎与数据桥接的页面由 `pages.ts` 经菜单 component 装载；
// 这里只导出宿主可能复用的纯逻辑/接口，切片内部表单组件保持私有。
export { defaultRule, defaultAction, defaultSimulationRange } from './engine/rule-defaults.mjs'
export { RuleEngineApi } from './engine/api'
export { DataBridgeApi } from './databridge/api'
