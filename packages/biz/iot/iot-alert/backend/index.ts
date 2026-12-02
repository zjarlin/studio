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
 * Controller 由 `./controllers` **子路径**单独导出（`controllers.generated.ts` 按它装配），
 * 本入口刻意不重复导出，避免同一端点被两处认领。契约操作的注册在 `operations.ts`
 * （宿主要副作用 import 的就是它）。告警实时通道与通知派发那一批服务则从本入口导出，
 * 供宿主 WS 插件与规则包按名注入。
 */
export {
  FAULT_ALARM_OPERATION_CONTRACT,
  PROCESS_OPERATION,
  STATISTICS_OPERATION,
} from './operations.ts'
export { faultAlarmStatistics, processFaultAlarm } from './service/fault-alarm-operation.ts'
export { IotFaultAlarmRecord } from './model/alarm-model.ts'
export type { FaultAlarmStatisticsView } from './model/alarm-model.ts'
// 告警实时通道：宿主 WS 插件构造 Hub、订阅事件总线；规则包在告警落库后 emit。
export { AlarmSocketHub } from './service/alarm-socket-hub.ts'
export type {
  AlarmEvent,
  AlarmSocketConnection,
  AlarmTokenVerifier,
} from './service/alarm-socket-hub.ts'
export {
  clearAlarmEventListeners,
  emitAlarmEvent,
  subscribeAlarmEvents,
} from './socket-event-bus.ts'
// 断线重连按 outbox id 补发；规则包声明 DI 注入并写库。
export { AlarmEventOutbox } from './service/alarm-event-outbox.ts'
export type { OutboxDb, OutboxEvent } from './service/alarm-event-outbox.ts'
// 规则动作的输出侧：通知派发器与摘要类型。
export { MAX_ATTEMPTS, NotificationDispatcher } from './service/notification-dispatcher.ts'
export type { DispatchSummary, RetrySummary } from './service/notification-dispatcher.ts'
export type { NotifyEvent } from './service/notify-resolve-service.ts'
