/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做副作用 import；组合根一次 `getAll(ApiController)` 取齐。
 * 新增 Controller 时只改这里，不改 `controllers.generated.ts` 或组合根。
 */
export { NotifyPolicyController } from './controller/notify-policy-controller.ts'
export { FaultAlarmController, AlarmLifecycleController } from './controller/alarm-controller.ts'
export { NotifyTemplateTestController } from './controller/notify-template-test-controller.ts'
// 规则引擎 Controller（原 `@zjarlin/iot-rule-ui/controllers`，2026-12-07 并入）。
export { RuleEngineController } from './controller/rule-engine-controller.ts'
export { WorkOrderController } from './controller/work-order-controller.ts'

import { NotifyPolicyController } from './controller/notify-policy-controller.ts'
import { FaultAlarmController, AlarmLifecycleController } from './controller/alarm-controller.ts'
import { NotifyTemplateTestController } from './controller/notify-template-test-controller.ts'
import { RuleEngineController } from './controller/rule-engine-controller.ts'
import { WorkOrderController } from './controller/work-order-controller.ts'

/** 给宿主用例逐类求值用（`typeof X === 'function'`），不参与装载顺序。 */
export const CONTROLLERS = [
  NotifyPolicyController,
  FaultAlarmController,
  AlarmLifecycleController,
  NotifyTemplateTestController,
  RuleEngineController,
  WorkOrderController,
]
