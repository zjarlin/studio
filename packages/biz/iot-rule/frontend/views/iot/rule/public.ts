// 规则功能切片的公开入口（SPI）。
//
// 规则引擎与数据桥接的页面由 `pages.ts` 经菜单 component 装载；
// 这里只导出宿主可能复用的纯逻辑与契约，切片内部表单组件保持私有。
// 服务实现不再从这里导出：调用方按 token 从容器取，见 `./shared` 与 `./di`。
export { defaultRule, defaultAction, defaultSimulationRange } from './engine/rule-defaults.mjs'
export type {
  RuleDraft,
  RuleDsl,
  RuleExecution,
  RuleFactCatalog,
  RuleLifecycleState,
  RuleSimulation,
  DataBridgeVO
} from '../../../../shared/index.ts'
export { RuleEngineService, DataBridgeService, IoTDataBridgeConfigType } from '../../../../shared/index.ts'
