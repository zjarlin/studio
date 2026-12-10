/**
 * 规则事件运行时：订阅函数由调用方注入，包内不依赖设备功能包。
 */
import { describe, expect, test } from 'bun:test'
import {
  attachRuleEventRuntime,
  type RuleEventDispatchPort,
} from '../backend/service/rule-event-runtime.ts'
import type { RuleObservedEvent, RuleStatusChangeEvent, RuleTelemetryEvent } from '../backend/service/rule-event-dispatcher.ts'

interface DispatcherProbe {
  readonly telemetry: RuleTelemetryEvent[]
  readonly observed: RuleObservedEvent[]
  readonly status: RuleStatusChangeEvent[]
  fail: boolean
}

function probe(): DispatcherProbe {
  return {
    telemetry: [],
    observed: [],
    status: [],
    fail: false,
  } as DispatcherProbe
}

function dispatcherOf(
  state: DispatcherProbe,
  sleepMillis = 0,
): RuleEventDispatchPort {
  return {
    async dispatch(event) {
      state.telemetry.push(event)
      if (state.fail) throw new Error('遥测派发失败')
      if (sleepMillis > 0) await Bun.sleep(sleepMillis)
      return { scanned: 0, executed: 0, failed: 0 }
    },
    async dispatchObserved(event) {
      state.observed.push(event)
      if (state.fail) throw new Error('事件派发失败')
      return { scanned: 0, executed: 0, failed: 0 }
    },
    async dispatchStatus(event) {
      state.status.push(event)
      if (state.fail) throw new Error('状态派发失败')
      return { scanned: 0, executed: 0, failed: 0 }
    },
  }
}

function bus<T>() {
  const listeners = new Set<(event: T) => void>()
  return {
    subscribe(listener: (event: T) => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit(event: T): void {
      for (const listener of [...listeners]) listener(event)
    },
    get size(): number {
      return listeners.size
    },
  }
}

function attach(state: DispatcherProbe, logger?: { warn: (message: string, fields?: Record<string, unknown>) => void }) {
  const telemetry = bus<RuleTelemetryEvent>()
  const observed = bus<RuleObservedEvent>()
  const status = bus<RuleStatusChangeEvent>()
  const attachment = attachRuleEventRuntime({
    dispatcher: dispatcherOf(state),
    subscribeTelemetry: telemetry.subscribe,
    subscribeObserved: observed.subscribe,
    subscribeStatus: status.subscribe,
    ...(logger === undefined ? {} : { logger }),
  })
  return { attachment, telemetry, observed, status }
}

const telemetryEvent: RuleTelemetryEvent = {
  nodeId: '3001',
  deviceId: '2001',
  tenantId: null,
  identifiers: ['temperature'],
  atMillis: 1,
}

const observedEvent: RuleObservedEvent = {
  eventId: '9007199254740993',
  nodeId: '3001',
  deviceId: '2001',
  tenantId: '2080523674778288136',
  key: 'alarm',
  source: 'opcua',
  sourceTimeMillis: null,
  receivedAtMillis: 1,
  data: { Severity: 500 },
}

const statusEvent: RuleStatusChangeEvent = {
  nodeId: '3001',
  deviceId: '2001',
  tenantId: null,
  oldStatus: 'OFFLINE',
  newStatus: 'ONLINE',
  atMillis: 1,
}

describe('规则事件运行时', () => {
  test('三条总线分别进入对应的派发入口，19 位编号保持字符串', async () => {
    const state = probe()
    const { attachment, telemetry, observed, status } = attach(state)
    try {
      telemetry.emit(telemetryEvent)
      observed.emit(observedEvent)
      status.emit(statusEvent)
      await Bun.sleep(0)
      expect(state.telemetry).toEqual([telemetryEvent])
      expect(state.observed).toEqual([observedEvent])
      expect(state.status).toEqual([statusEvent])
      expect(state.observed[0]?.eventId).toBe('9007199254740993')
      expect(state.observed[0]?.tenantId).toBe('2080523674778288136')
    } finally {
      attachment.dispose()
    }
  })

  test('一条总线的派发失败不影响另一条总线继续工作', async () => {
    const state = probe()
    state.fail = true
    const warnings: string[] = []
    const { attachment, telemetry, observed, status } = attach(state, {
      warn: (message) => warnings.push(message),
    })
    try {
      telemetry.emit(telemetryEvent)
      observed.emit(observedEvent)
      status.emit(statusEvent)
      await Bun.sleep(0)
      expect(state.telemetry).toHaveLength(1)
      expect(state.observed).toHaveLength(1)
      expect(state.status).toHaveLength(1)
      expect(warnings).toEqual(['遥测触发的规则派发失败', '事件触发的规则派发失败', '状态触发的规则派发失败'])
    } finally {
      attachment.dispose()
    }
  })

  test('派发入口同步抛错时留下诊断，不冒到总线回调', async () => {
    // 真实实现是 `async` 方法，但探针、代理或装饰器可能同步抛错。若在调用
    // `track()` 之前就抛出，异常会冒回总线而总线的空 catch 会把它静默吞掉；
    // 这里要求异常被登记链捕获并留下同一条失败日志。
    const warnings: string[] = []
    const telemetry = bus<RuleTelemetryEvent>()
    const observed = bus<RuleObservedEvent>()
    const attachment = attachRuleEventRuntime({
      dispatcher: {
        dispatch() {
          throw new Error('同步派发失败')
        },
        async dispatchObserved() {
          return { scanned: 0, executed: 0, failed: 0 }
        },
        async dispatchStatus() {
          return { scanned: 0, executed: 0, failed: 0 }
        },
      } as RuleEventDispatchPort,
      subscribeTelemetry: telemetry.subscribe,
      subscribeObserved: observed.subscribe,
      subscribeStatus: () => () => {},
      logger: { warn: (message) => warnings.push(message) },
    })
    try {
      expect(() => telemetry.emit(telemetryEvent)).not.toThrow()
      await Bun.sleep(0)
      expect(warnings).toEqual(['遥测触发的规则派发失败'])
    } finally {
      await attachment.drain()
    }
  })

  test('dispose 幂等，退订后三条总线都不再收到事件', () => {
    const state = probe()
    const { attachment, telemetry, observed, status } = attach(state)
    attachment.dispose()
    attachment.dispose()
    telemetry.emit(telemetryEvent)
    observed.emit(observedEvent)
    status.emit(statusEvent)
    expect(telemetry.size).toBe(0)
    expect(observed.size).toBe(0)
    expect(status.size).toBe(0)
    expect(state.telemetry).toHaveLength(0)
    expect(state.observed).toHaveLength(0)
    expect(state.status).toHaveLength(0)
  })

  test('第二条订阅失败时撤销第一条订阅', () => {
    const state = probe()
    const telemetry = bus<RuleTelemetryEvent>()
    expect(() => attachRuleEventRuntime({
      dispatcher: dispatcherOf(state),
      subscribeTelemetry: telemetry.subscribe,
      subscribeObserved: () => {
        throw new Error('事件总线未就绪')
      },
      subscribeStatus: () => () => {},
    })).toThrow('事件总线未就绪')
    expect(telemetry.size).toBe(0)
  })

  test('退订失败留诊断，另一条总线仍被释放', () => {
    const state = probe()
    const warnings: string[] = []
    const telemetry = bus<RuleTelemetryEvent>()
    const observed = bus<RuleObservedEvent>()
    const attachment = attachRuleEventRuntime({
      dispatcher: dispatcherOf(state),
      subscribeTelemetry: (listener) => {
        telemetry.subscribe(listener)
        return () => {
          throw new Error('遥测退订失败')
        }
      },
      subscribeObserved: observed.subscribe,
      subscribeStatus: () => () => {},
      logger: { warn: (message) => warnings.push(message) },
    })
    attachment.dispose()
    expect(warnings).toEqual(['遥测总线退订失败'])
    expect(observed.size).toBe(0)
  })

  test('生命周期早于回调完成时不再派发下一条，但已开始的派发会自然结束', async () => {
    const state = probe()
    const telemetry = bus<RuleTelemetryEvent>()
    const observed = bus<RuleObservedEvent>()
    const attachment = attachRuleEventRuntime({
      dispatcher: dispatcherOf(state, 1),
      subscribeTelemetry: telemetry.subscribe,
      subscribeObserved: observed.subscribe,
      subscribeStatus: () => () => {},
    })
    telemetry.emit(telemetryEvent)
    attachment.dispose()
    telemetry.emit({ ...telemetryEvent, identifiers: ['pressure'] })
    await Bun.sleep(2)
    expect(state.telemetry).toHaveLength(1)
  })

  test('drain 等所有已开始的派发落定后才返回，期间不再接收新事件', async () => {
    // 关停顺序是「退订 -> 关库」。退订只能挡住新回调；已经开始的规则执行仍会
    // 写告警与执行记录。drain 必须等它们全部结束，否则正常停机会在数据库关闭
    // 之后继续跑，产生失败且没有补扫。
    const state = probe()
    const gate = { release: undefined as undefined | (() => void) }
    const entered: string[] = []
    const telemetry = bus<RuleTelemetryEvent>()
    const observed = bus<RuleObservedEvent>()
    const dispatcher: RuleEventDispatchPort = {
      async dispatch(event) {
        entered.push('telemetry')
        await new Promise<void>((resolve) => { gate.release = resolve })
        state.telemetry.push(event)
        return { scanned: 1, executed: 1, failed: 0 }
      },
      async dispatchObserved(event) {
        entered.push('observed')
        state.observed.push(event)
        return { scanned: 1, executed: 1, failed: 0 }
      },
      async dispatchStatus() {
        return { scanned: 0, executed: 0, failed: 0 }
      },
    }
    const attachment = attachRuleEventRuntime({
      dispatcher,
      subscribeTelemetry: telemetry.subscribe,
      subscribeObserved: observed.subscribe,
      subscribeStatus: () => () => {},
    })
    telemetry.emit(telemetryEvent)
    observed.emit(observedEvent)
    await Bun.sleep(0)
    // disposal 会先挡掉后续事件，再等待在途遥测派发。
    const disposal = attachment.drain()
    telemetry.emit({ ...telemetryEvent, identifiers: ['after-drain'] })
    let settled = false
    void disposal.then(() => { settled = true })
    await Bun.sleep(10)
    expect(settled).toBe(false)
    expect(state.observed).toEqual([observedEvent])
    expect(telemetry.size).toBe(0)
    expect(observed.size).toBe(0)

    gate.release?.()
    await disposal
    expect(settled).toBe(true)
    expect(state.telemetry).toEqual([telemetryEvent])
  })

  test('退订后总线的旧监听器快照也不再开始新的派发', async () => {
    const state = probe()
    const telemetry = bus<RuleTelemetryEvent>()
    const observed = bus<RuleObservedEvent>()
    let retained: ((event: RuleTelemetryEvent) => void) | undefined
    const attachment = attachRuleEventRuntime({
      dispatcher: dispatcherOf(state),
      subscribeTelemetry: (listener) => {
        retained = listener
        return telemetry.subscribe(listener)
      },
      subscribeObserved: observed.subscribe,
      subscribeStatus: () => () => {},
    })
    attachment.dispose()
    // 总线在退订那一刻已经复制了监听器快照；直接调用旧引用模拟这条迟到回调。
    retained?.(telemetryEvent)
    observed.emit(observedEvent)
    await Bun.sleep(0)
    expect(state.telemetry).toHaveLength(0)
    expect(state.observed).toHaveLength(0)
  })
})
