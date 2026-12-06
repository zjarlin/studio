/**
 * 规则事件运行时接线：把遥测批次与已提交原生事件接到规则派发器。
 *
 * `iot-rule` 不直接依赖 `iot-device`。总线订阅函数由调用方传入，宿主和独立进程
 * 因此可以复用同一份订阅、失败隔离与退订逻辑，而不必各自复制一遍。
 */
import type {
  RuleEventDispatchResult,
  RuleObservedEvent,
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
}

/** 只使用宿主日志器的告警面，避免把后台运行时绑定到某一种日志实现。 */
export interface RuleEventRuntimeLogger {
  warn(message: string, fields?: Record<string, unknown>): void
}

export interface AttachRuleEventRuntimeOptions {
  readonly dispatcher: RuleEventDispatchPort
  readonly subscribeTelemetry: (listener: (event: RuleTelemetryEvent) => void) => () => void
  readonly subscribeObserved: (listener: (event: RuleObservedEvent) => void) => () => void
  readonly logger?: RuleEventRuntimeLogger
}

/** 一次事件接线的生命周期；`dispose()` 幂等，重复调用不会重复退订。 */
export interface RuleEventRuntimeAttachment {
  dispose(): void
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

  const onTelemetry = (event: RuleTelemetryEvent): void => {
    if (disposed) return
    void dispatcher
      .dispatch(event, (error, versionId) => {
        logger?.warn('遥测触发的规则执行失败', {
          versionId,
          error: messageOf(error),
        })
      })
      .catch((error: unknown) => {
        logger?.warn('遥测触发的规则派发失败', {
          nodeId: event.nodeId,
          error: messageOf(error),
        })
      })
  }

  const onObserved = (event: RuleObservedEvent): void => {
    if (disposed) return
    void dispatcher
      .dispatchObserved(event, (error, versionId) => {
        logger?.warn('事件触发的规则执行失败', {
          versionId,
          eventId: event.eventId,
          error: messageOf(error),
        })
      })
      .catch((error: unknown) => {
        logger?.warn('事件触发的规则派发失败', {
          eventId: event.eventId,
          nodeId: event.nodeId,
          error: messageOf(error),
        })
      })
  }

  let unsubscribeTelemetry: (() => void) | undefined
  let unsubscribeObserved: (() => void) | undefined
  try {
    unsubscribeTelemetry = options.subscribeTelemetry(onTelemetry)
    unsubscribeObserved = options.subscribeObserved(onObserved)
  } catch (error) {
    // 第二条订阅失败时不能把第一条留在这个进程里；启动失败由调用方处理。
    safeUnsubscribe(unsubscribeTelemetry, logger, '遥测总线退订失败')
    throw error
  }

  return {
    dispose(): void {
      if (disposed) return
      disposed = true
      // 两条退订分别执行：其中一条实现抛错时，另一条仍必须释放。
      safeUnsubscribe(unsubscribeTelemetry, logger, '遥测总线退订失败')
      safeUnsubscribe(unsubscribeObserved, logger, '事件总线退订失败')
    },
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
