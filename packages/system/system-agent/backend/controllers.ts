/**
 * 本包贡献的 Controller 清单。
 *
 * 宿主对 `./controllers` 做副作用 import；新增 Controller 时只改这里，
 * 不改 `backend-ts/generated/controllers.generated.ts`。
 */
export { AgentController } from './controller/agent-controller.ts'

// 副作用导入：包被宿主装载（./controllers）时即注册本包的环境键（PI_*）。
import './environment.ts'

import { AgentController } from './controller/agent-controller.ts'

/** 给宿主用例逐类求值用（`typeof X === 'function'`），不参与装载顺序。 */
export const CONTROLLERS = [AgentController]
