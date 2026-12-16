/** 规则域后端能力出口。页面只依赖 `shared`，不从这个入口 import。 */
export { RuleRepository } from './service/rule-repository.ts'
export { RuleStore } from './service/rule-store.ts'
export { RuleCompiler } from './service/rule-compiler.ts'
export { RuleEngineService } from './service/rule-engine-service.ts'
export {
  RuleScheduler,
  RULE_SCHEDULER_SERVICE,
  RULE_SCHEDULE_INTERVAL_MILLIS,
  type RuleSchedulerTickResult,
} from './service/rule-scheduler.ts'
export {
  RuleEventDispatcher,
  RULE_EVENT_DISPATCHER_SERVICE,
  type RuleTelemetryEvent,
  type RuleTelemetrySampleValue,
  type RuleObservedEvent,
  type RuleStatusChangeEvent,
  type RuleEventDispatchResult,
  type PendingRuleTelemetryDispatch,
  TELEMETRY_DISPATCH_LEASE_MILLIS,
} from './service/rule-event-dispatcher.ts'
export {
  RuleEventReplayScanner,
  RULE_EVENT_REPLAY_SERVICE,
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
  RULE_EVENT_RUNTIME_FACTORY,
  RuleEventRuntimeFactory,
  attachRuleEventRuntime,
  type AttachRuleEventRuntimeOptions,
  type RuleEventDispatchPort,
  type RuleEventErrorReporter,
  type RuleEventRuntimeAttachment,
  type RuleEventRuntimeLogger,
} from './service/rule-event-runtime.ts'
export {
  DEFAULT_DEVICE_CONTROL_PORT,
  DefaultDeviceControlPort,
  type DeviceControlPort,
  type DeviceControlRequest,
  type DeviceControlResult,
  type DeviceControlState,
} from './service/device-control-port.ts'
export { ruleFactCatalog, compilerCatalogView, eventFactValues } from './service/rule-catalog.ts'
export { loadRuleFactCatalog } from './service/rule-catalog-loader.ts'
export { evaluate, evaluateExpression, evaluateCondition } from './service/rule-evaluator.ts'
