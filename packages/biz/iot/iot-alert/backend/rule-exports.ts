/** 规则域后端能力出口。页面只依赖 `shared`，不从这个入口 import。 */
export { RuleRepository } from './service/rule-repository.ts'
export { RuleStore } from './service/rule-store.ts'
export { RuleCompiler } from './service/rule-compiler.ts'
export { RuleEngineService } from './service/rule-engine-service.ts'
export {
  RuleScheduler,
  RULE_SCHEDULE_INTERVAL_MILLIS,
  type RuleSchedulerTickResult,
} from './service/rule-scheduler.ts'
export {
  RuleEventDispatcher,
  type RuleTelemetryEvent,
  type RuleTelemetrySampleValue,
  type RuleObservedEvent,
  type RuleStatusChangeEvent,
  type RuleEventDispatchResult,
} from './service/rule-event-dispatcher.ts'
export {
  RuleEventReplayScanner,
  DEFAULT_RULE_EVENT_REPLAY_OPTIONS,
  RULE_EVENT_REPLAY_INTERVAL_MILLIS,
  type RuleEventReplayOptions,
  type RuleEventReplayTickResult,
} from './service/rule-event-replay.ts'
export {
  createRuleRuntime,
  type CreateRuleRuntimeOptions,
  type RuleRuntime,
  type RuleRuntimeDb,
} from './service/rule-runtime-factory.ts'
export {
  attachRuleEventRuntime,
  type AttachRuleEventRuntimeOptions,
  type RuleEventDispatchPort,
  type RuleEventErrorReporter,
  type RuleEventRuntimeAttachment,
  type RuleEventRuntimeLogger,
} from './service/rule-event-runtime.ts'
export {
  DefaultDeviceControlPort,
  type DeviceControlPort,
  type DeviceControlRequest,
  type DeviceControlResult,
  type DeviceControlState,
} from './service/device-control-port.ts'
export { WorkOrderStore } from './service/work-order-store.ts'
export { ruleFactCatalog, compilerCatalogView, eventFactValues } from './service/rule-catalog.ts'
export { loadRuleFactCatalog } from './service/rule-catalog-loader.ts'
export { evaluate, evaluateExpression, evaluateCondition } from './service/rule-evaluator.ts'
