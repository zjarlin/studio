/**
 * 「IoT 告警」功能包的后端半边。
 *
 * ## 这里只有两条契约操作，没有 Controller
 *
 * 包的页面（告警配置 / 告警记录 / 推送人 / 推送策略）由 `@zjarlin/system-runtime-crud`
 * 按 `runtime_resource` 的元数据渲染与读写 —— 它们**不需要一行后端代码**。
 * 真正需要手写业务语义的只有 `CONTRACT:iotFaultAlarmOperation` 那两条：
 *
 * | 端点 | 为什么手写 |
 * | --- | --- |
 * | `POST /iot/fault-alarm/process` | 「已处理不许再处理」「描述 trim 后非空且 ≤ 1000」是 Kotlin 里手写的判据，元数据推不出来 |
 * | `GET /iot/fault-alarm/statistics` | 四次 `count` 的口径（`NULL` 不计入任何分项但计入 total）同上 |
 *
 * 所以本包**不导出 `./controllers`**：端点由 `system-contract-crud` 的
 * `ContractOperationController` 按契约注册，谁实现由 `./operations` 的注册决定。
 *
 * 注册本身在 `operations.ts`（那个文件才是宿主要副作用 import 的）。
 * `index.ts` 只是把同一批符号再导出一遍，给「直接 import 本包」的调用方与用例。
 */
export {
  FAULT_ALARM_OPERATION_CONTRACT,
  PROCESS_OPERATION,
  STATISTICS_OPERATION,
} from './operations.ts'
export { faultAlarmStatistics, processFaultAlarm } from './service/fault-alarm-operation.ts'
export { IotFaultAlarmRecord } from './model/alarm-model.ts'
export type { FaultAlarmStatisticsView } from './model/alarm-model.ts'
