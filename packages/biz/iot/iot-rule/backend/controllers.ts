/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 * 规则引擎 14 条端点全部实现；数据桥梁 6 条整族 reserved。
 */
export { RuleEngineController, DataBridgeController } from './controller/rule-engine-controller.ts'

import { RuleEngineController, DataBridgeController } from './controller/rule-engine-controller.ts'

export const CONTROLLERS = [RuleEngineController, DataBridgeController]
