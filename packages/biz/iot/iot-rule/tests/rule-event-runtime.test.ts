/**
 * 规则事件运行时：订阅函数由调用方注入，包内不依赖设备功能包。
 */
import { describe, expect, test } from 'bun:test'
import {
  attachRuleEventRuntime,
  type RuleEventDispatchPort,
} from '../backend/service/rule-event-runtime.ts'
import type { RuleObservedEvent, RuleTelemetryEvent } from '../backend/service/rule-event-dispatcher.ts'

interface DispatcherProbe {
  readonly telemetry: RuleTelemetryEvent[]
  readonly observed: RuleObservedEvent[]
  fail: boolean
}

function probe(): DispatcherProbe {
  return {
    telemetry: [],
    observed: [],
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
  const attachment = attachRuleEventRuntime({
    dispatcher: dispatcherOf(state),
    subscribeTelemetry: telemetry.subscribe,
    subscribeObserved: observed.subscribe,
    ...(logger === undefined ? {} : { logger }),
  })
  return { attachment, telemetry, observed }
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

describe('规则事件运行时', () => {
  test('两条总线分别进入对应的派发入口，19 位编号保持字符串', async () => {
    const state = probe()
    const { attachment, telemetry, observed } = attach(state)
    try {
      telemetry.emit(telemetryEvent)
      observed.emit(observedEvent)
      await Bun.sleep(0)
      expect(state.telemetry).toEqual([telemetryEvent])
      expect(state.observed).toEqual([observedEvent])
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
    const { attachment, telemetry, observed } = attach(state, {
      warn: (message) => warnings.push(message),
    })
    try {
      telemetry.emit(telemetryEvent)
      observed.emit(observedEvent)
      await Bun.sleep(0)
      expect(state.telemetry).toHaveLength(1)
      expect(state.observed).toHaveLength(1)
      expect(warnings).toEqual(['遥测触发的规则派发失败', '事件触发的规则派发失败'])
    } finally {
      attachment.dispose()
    }
  })

  test('dispose 幂等，退订后两条总线都不再收到事件', () => {
    const state = probe()
    const { attachment, telemetry, observed } = attach(state)
    attachment.dispose()
    attachment.dispose()
    telemetry.emit(telemetryEvent)
    observed.emit(observedEvent)
    expect(telemetry.size).toBe(0)
    expect(observed.size).toBe(0)
    expect(state.telemetry).toHaveLength(0)
    expect(state.observed).toHaveLength(0)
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
    })
    telemetry.emit(telemetryEvent)
    attachment.dispose()
    telemetry.emit({ ...telemetryEvent, identifiers: ['pressure'] })
    await Bun.sleep(2)
    expect(state.telemetry).toHaveLength(1)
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
