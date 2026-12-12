/**
 * 规则事件运行时接线：把遥测批次与已提交原生事件接到规则派发器。
 *
 * 规则引擎半边不直接依赖 `iot-device`。总线订阅函数由调用方传入，宿主和独立进程
 * 因此可以复用同一份订阅、失败隔离与退订逻辑，而不必各自复制一遍。
 */
import { Single, type ServiceToken } from "@zjarlin/cordis-ext/backend"
import type { LogFields } from "@zjarlin/platform-logger/shared"
import type {
  RuleEventDispatchResult,
  RuleObservedEvent,
  RuleStatusChangeEvent,
  RuleTelemetryEvent,
} from './rule-event-dispatcher.ts'

export type RuleEventErrorReporter = (error: unknown, versionId: string) => void

/** 规则派发器的最小端口；测试可以替换成记录调用的探针。 */
export interface RuleEventDispatchPort {
  dispatch(
    event: RuleTelemetryEvent,
    onError?: RuleEventErrorReporter,
  ): Promise<RuleEventDispatchResult>
  dispatchObserved(
    event: RuleObservedEvent,
    onError?: RuleEventErrorReporter,
  ): Promise<RuleEventDispatchResult>
  dispatchStatus(
    event: RuleStatusChangeEvent,
    onError?: RuleEventErrorReporter,
  ): Promise<RuleEventDispatchResult>
}

/**
 * 只使用宿主日志器的告警面，避免把后台运行时绑定到某一种日志实现。
 *
 * 字段类型取自 `@zjarlin/platform-logger/shared`：这里的收窄是**能力**上的
 * （只允许告警），而不是形状上的第二套定义 —— 宿主传 `Logger` 即可满足。
 */
export interface RuleEventRuntimeLogger {
  warn(message: string, fields?: LogFields): void
}

export interface AttachRuleEventRuntimeOptions {
  readonly dispatcher: RuleEventDispatchPort
  readonly subscribeTelemetry: (listener: (event: RuleTelemetryEvent) => void) => () => void
  readonly subscribeObserved: (listener: (event: RuleObservedEvent) => void) => () => void
  readonly subscribeStatus: (listener: (event: RuleStatusChangeEvent) => void) => () => void
  readonly logger?: RuleEventRuntimeLogger
}

/** 一次事件接线的生命周期；`dispose()` 幂等，重复调用不会重复退订。 */
export interface RuleEventRuntimeAttachment {
  /**
   * 停止接收新事件，只做同步退订。
   *
   * 宿主在卸载插件树时不能保证后续还有机会异步等待；需要等已开始派发落定的
   * 调用方应改用 `drain()`。`dispose()` 之后 `drain()` 仍会等待同一批在途任务。
   */
  dispose(): void
  /**
   * 停止接收新事件并等待所有已开始的派发结束。
   *
   * 规则执行会写告警与执行记录，调用方必须在关闭数据库连接之前 `await` 它。
   * 幂等：重复调用返回同一个 Promise。
   */
  drain(): Promise<void>
}

/**
 * 建立两条总线订阅，返回可重复调用的退订句柄。
 *
 * 总线回调是同步投递，规则执行是异步的；这里不让派发失败冒泡到采集循环，
 * 也不让一条总线的成功依赖另一条总线的订阅结果。第二条订阅失败时会先撤销
 * 已经建立的第一条，避免启动失败后留下半截监听器。
 */
export function attachRuleEventRuntime(
  options: AttachRuleEventRuntimeOptions,
): RuleEventRuntimeAttachment {
  const { dispatcher, logger } = options
  let disposed = false
  /** 已开始、尚未落定的派发；`drain()` 等它们全部结束。 */
  const inFlight = new Set<Promise<void>>()
  let draining: Promise<void> | undefined

  /** 登记一次异步派发；失败已在调用处的 catch 里记录，不再向外抛。 */
  const track = (dispatch: Promise<unknown>): void => {
    // 派发结果只供原调用方统计，不影响关停；登记表统一收成 `Promise<void>`。
    const settled = dispatch.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      inFlight.delete(settled)
    })
    inFlight.add(settled)
  }

  const onTelemetry = (event: RuleTelemetryEvent): void => {
    if (disposed) return
    track(Promise.resolve().then(() => dispatcher
      .dispatch(event, (error, versionId) => {
        logger?.warn('遥测触发的规则执行失败', {
          versionId,
          error: messageOf(error),
        })
      }))
      .catch((error: unknown) => {
        logger?.warn('遥测触发的规则派发失败', {
          nodeId: event.nodeId,
          error: messageOf(error),
        })
      }))
  }

  const onObserved = (event: RuleObservedEvent): void => {
    if (disposed) return
    track(Promise.resolve().then(() => dispatcher
      .dispatchObserved(event, (error, versionId) => {
        logger?.warn('事件触发的规则执行失败', {
          versionId,
          eventId: event.eventId,
          error: messageOf(error),
        })
      }))
      .catch((error: unknown) => {
        logger?.warn('事件触发的规则派发失败', {
          eventId: event.eventId,
          nodeId: event.nodeId,
          error: messageOf(error),
        })
      }))
  }

  const onStatus = (event: RuleStatusChangeEvent): void => {
    if (disposed) return
    track(Promise.resolve().then(() => dispatcher
      .dispatchStatus(event, (error, versionId) => {
        logger?.warn('状态触发的规则执行失败', {
          versionId,
          nodeId: event.nodeId,
          error: messageOf(error),
        })
      }))
      .catch((error: unknown) => {
        logger?.warn('状态触发的规则派发失败', {
          nodeId: event.nodeId,
          oldStatus: event.oldStatus,
          newStatus: event.newStatus,
          error: messageOf(error),
        })
      }))
  }

  let unsubscribeTelemetry: (() => void) | undefined
  let unsubscribeObserved: (() => void) | undefined
  let unsubscribeStatus: (() => void) | undefined
  try {
    unsubscribeTelemetry = options.subscribeTelemetry(onTelemetry)
    unsubscribeObserved = options.subscribeObserved(onObserved)
    unsubscribeStatus = options.subscribeStatus(onStatus)
  } catch (error) {
    // 第二条订阅失败时不能把第一条留在这个进程里；启动失败由调用方处理。
    safeUnsubscribe(unsubscribeTelemetry, logger, '遥测总线退订失败')
    safeUnsubscribe(unsubscribeObserved, logger, '事件总线退订失败')
    throw error
  }

  return {
    dispose(): void {
      if (disposed) return
      disposed = true
      // 三条退订分别执行：其中一条实现抛错时，另一条仍必须释放。
      safeUnsubscribe(unsubscribeTelemetry, logger, '遥测总线退订失败')
      safeUnsubscribe(unsubscribeObserved, logger, '事件总线退订失败')
      safeUnsubscribe(unsubscribeStatus, logger, '状态总线退订失败')
    },
    drain(): Promise<void> {
      // 先挡新事件并退订，再等已经开始的派发。重复调用共享同一个 Promise。
      if (draining !== undefined) return draining
      draining = (async () => {
        thisDispose()
        // Promise.all 在空集合上立即 resolve；派发集合在 finally 中自清理，
        // 这里只等调用时刻已经在册的任务。
        while (inFlight.size > 0) {
          await Promise.all([...inFlight])
        }
      })()
      return draining
    },
  }

  function thisDispose(): void {
    if (disposed) return
    disposed = true
    safeUnsubscribe(unsubscribeTelemetry, logger, '遥测总线退订失败')
    safeUnsubscribe(unsubscribeObserved, logger, '事件总线退订失败')
    safeUnsubscribe(unsubscribeStatus, logger, '状态总线退订失败')
  }
}

/** 退订失败只留诊断；关停不应该被一个已经失效的监听器阻断。 */
function safeUnsubscribe(
  unsubscribe: (() => void) | undefined,
  logger: RuleEventRuntimeLogger | undefined,
  message: string,
): void {
  if (unsubscribe === undefined) return
  try {
    unsubscribe()
  } catch (error) {
    logger?.warn(message, { error: messageOf(error) })
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}


/** 规则事件接线工厂；宿主只提供总线订阅与日志端口。 */
export const RULE_EVENT_RUNTIME_FACTORY: ServiceToken<RuleEventRuntimeFactory> =
  Symbol.for('zjarlin.iot-alert.rule-event-runtime-factory') as ServiceToken<RuleEventRuntimeFactory>

@Single(RULE_EVENT_RUNTIME_FACTORY)
export class RuleEventRuntimeFactory {
  attach(options: AttachRuleEventRuntimeOptions): RuleEventRuntimeAttachment {
    return attachRuleEventRuntime(options)
  }
}
