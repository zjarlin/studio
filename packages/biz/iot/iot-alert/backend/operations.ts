/**
 * 「IoT 告警」的契约操作内核**注册入口**（`exports["./operations"]` 指向这里）。
 *
 * ## 为什么单开一个出口，而不是塞在 `./backend` 里
 *
 * 宿主对 `./operations` 做**副作用 import**（见
 * `backend-ts/generated/operations.generated.ts`），而对 `./backend` 不做 ——
 * `./backend` 是「这个包对外提供的类与类型」，import 它等于把整个包拖进依赖图。
 * 两者混在一起之后，「装了哪些契约操作内核」就不再是一份可枚举的清单，而是
 * 「谁碰巧 import 了某个 index」。
 *
 * 这与 `./controllers`（副作用 import 完成 `@Single(ApiController)` 登记）是**同一条**
 * 判据，只是登记的东西不同：那边登记路由装配者，这边登记业务内核。
 *
 * ## 注册发生在模块求值期
 *
 * `registerContractOperation()` 是同步、无容器的模块级 `Map`（理由见
 * `system-api/backend/contract-operations.ts` 的文件头）。所以本文件被求值的那一刻，
 * 两条端点就「可注册」了；真正决定它们存不存在的是契约 ——
 * 「契约里有、内核也有 → 注册；契约有、内核没有 → 404」（见 `ContractOperationController`）。
 */
import { registerContractOperation } from '@zjarlin/system-api/backend'
import { faultAlarmStatistics, processFaultAlarm } from './service/fault-alarm-operation.ts'

/** `CONTRACT:iotFaultAlarmOperation` 的两个操作码。 */
export const FAULT_ALARM_OPERATION_CONTRACT = 'CONTRACT:iotFaultAlarmOperation'
export const PROCESS_OPERATION = 'process'
export const STATISTICS_OPERATION = 'statistics'

registerContractOperation(FAULT_ALARM_OPERATION_CONTRACT, PROCESS_OPERATION, processFaultAlarm)
registerContractOperation(FAULT_ALARM_OPERATION_CONTRACT, STATISTICS_OPERATION, faultAlarmStatistics)
