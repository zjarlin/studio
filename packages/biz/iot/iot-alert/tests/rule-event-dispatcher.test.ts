/**
 * EVENT 触发：只有勾选 EVENT、且条件引用了本批遥测点位的当前发布版本才执行，
 * 并把执行范围收窄到发生变化的图节点。单条失败不影响同批其他规则。
 */
import { describe, expect, test } from 'bun:test'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { eventFactValues } from '../backend/service/rule-catalog.ts'
import { evaluateCondition } from '../backend/service/rule-evaluator.ts'
import { RuleEventDispatcher, type RuleStatusChangeEvent, type RuleTelemetryEvent } from '../backend/service/rule-event-dispatcher.ts'
import type { RuleComparisonOperator, RuleDsl } from '../shared/index.ts'

const LARGE_TENANT = '9223372036854775807'

function dsl(
  modes: string[],
  field = 'device.telemetry.temperature',
  operator: RuleComparisonOperator = 'GT',
  right: unknown = 80,
): RuleDsl {
  return {
    dslVersion: '1.0',
    ruleCode: 'event_rule',
    name: '事件规则',
    scope: { rootFact: 'device' },
    when: {
      type: 'CONDITION',
      source: 'device',
      predicate: { type: 'CONDITION', left: field, operator, right },
    },
    then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
    triggerModes: modes,
    testSamples: [],
  }
}

const event: RuleTelemetryEvent = {
  nodeId: '3001',
  deviceId: '2001',
  tenantId: null,
  identifiers: ['temperature'],
  atMillis: Date.now(),
}

function harness(
  versions: ReadonlyArray<{ readonly id: string; readonly dsl: RuleDsl }>,
  failIds: readonly string[] = [],
  delayMs = 0,
  runDelayMs = 0,
  leaseOptions?: { readonly leaseMillis?: number; readonly renewalIntervalMillis?: number },
): {
  dispatcher: RuleEventDispatcher
  runs: Array<Record<string, unknown>>
  errors: string[]
  tenantQueries: Array<string | null>
  marked: string[]
  renewals: string[]
  failMark: { value: boolean }
} {
  const runs: Array<Record<string, unknown>> = []
  const errors: string[] = []
  const tenantQueries: Array<string | null> = []
  const marked: string[] = []
  const renewals: string[] = []
  const failMark = { value: false }
  const ledger = new MemoryEventLedger()
  const dispatcher = new RuleEventDispatcher(
    {
      activeVersions: async (tenantId: string | null) => {
        tenantQueries.push(tenantId)
        if (delayMs > 0) await Bun.sleep(delayMs)
        return versions
      },
      claimEventVersion: ledger.claim,
      completeEventVersion: ledger.complete,
      releaseEventVersion: ledger.release,
      renewEventVersion: async (input: Parameters<MemoryEventLedger['renew']>[0]) => {
        renewals.push(input.ruleVersionId)
        return await ledger.renew(input)
      },
      markObservedEventDispatched: async (eventId: string) => {
        if (failMark.value) throw new Error('事件派发标记失败')
        marked.push(eventId)
        return true
      },
    } as never,
    {
      run: async (input: Record<string, unknown>) => {
        runs.push(input)
        if (runDelayMs > 0) await Bun.sleep(runDelayMs)
        if (failIds.includes(String(input.versionId))) throw new Error('规则执行失败')
      },
    } as never,
    leaseOptions,
  )
  return { dispatcher, runs, errors, tenantQueries, marked, renewals, failMark }
}

/** 进程内账本桩：行为与 RuleStore 的 claim/complete/release 一致，便于证明重启语义。 */
class MemoryEventLedger {
  private readonly rows = new Map<string, { state: 'CLAIMED' | 'COMPLETED'; token: string | null; leaseUntil: number }>()

  get size(): number {
    return this.rows.size
  }

  readonly claim = async (input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
    leaseMillis: number
  }): Promise<'claimed' | 'busy' | 'completed'> => {
    const key = `${input.observedEventId}:${input.ruleVersionId}`
    const existing = this.rows.get(key)
    if (existing?.state === 'COMPLETED') return 'completed'
    if (existing !== undefined && existing.leaseUntil >= Date.now()) return 'busy'
    this.rows.set(key, {
      state: 'CLAIMED',
      token: input.claimToken,
      leaseUntil: Date.now() + input.leaseMillis,
    })
    return 'claimed'
  }

  readonly complete = async (input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
  }): Promise<boolean> => {
    const key = `${input.observedEventId}:${input.ruleVersionId}`
    const existing = this.rows.get(key)
    if (existing?.state !== 'CLAIMED' || existing.token !== input.claimToken) return false
    this.rows.set(key, { state: 'COMPLETED', token: null, leaseUntil: 0 })
    return true
  }

  readonly release = async (input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
  }): Promise<boolean> => {
    const key = `${input.observedEventId}:${input.ruleVersionId}`
    const existing = this.rows.get(key)
    if (existing?.state !== 'CLAIMED' || existing.token !== input.claimToken) return false
    this.rows.delete(key)
    return true
  }

  readonly renew = async (input: {
    observedEventId: string
    ruleVersionId: string
    claimToken: string
    leaseMillis: number
  }): Promise<boolean> => {
    const key = `${input.observedEventId}:${input.ruleVersionId}`
    const existing = this.rows.get(key)
    if (existing?.state !== 'CLAIMED' || existing.token !== input.claimToken) return false
    this.rows.set(key, { ...existing, leaseUntil: Date.now() + input.leaseMillis })
    return true
  }

  seedClaim(eventId: string, versionId: string, token: string, leaseUntil: number): void {
    this.rows.set(`${eventId}:${versionId}`, { state: 'CLAIMED', token, leaseUntil })
  }

  expire(eventId: string, versionId: string): void {
    const key = `${eventId}:${versionId}`
    const existing = this.rows.get(key)
    if (existing !== undefined) this.rows.set(key, { ...existing, leaseUntil: 0 })
  }
}

describe('EVENT 事件触发派发', () => {
  test('只跑勾选 EVENT 且引用了本批点位的版本，并收窄到变化节点', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-event', dsl: dsl(['EVENT']) },
      { id: 'v-schedule', dsl: dsl(['SCHEDULE']) },
      { id: 'v-other-field', dsl: dsl(['EVENT'], 'device.status') },
    ])
    const result = await dispatcher.dispatch(event)
    expect(result).toEqual({ scanned: 3, executed: 1, failed: 0 })
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ versionId: 'v-event', mode: 'EVENT', nodeIds: ['3001'], limit: 20 })
  })

  test('长执行期间已提交事件版本会周期续租', async () => {
    const { dispatcher, renewals } = harness(
      [{ id: 'v-renew', dsl: dsl(['EVENT'], 'device.event.alarm.Severity') }],
      [],
      0,
      90,
      { leaseMillis: 60, renewalIntervalMillis: 10 },
    )
    const result = await dispatcher.dispatchObserved({
      eventId: '9007199254740993',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { Severity: 500 },
    })
    expect(result).toEqual({ scanned: 1, executed: 1, failed: 0 })
    expect(renewals.filter((id) => id === 'v-renew').length).toBeGreaterThan(0)
  })

  test('产品根对象的事件复判使用全量上限，避免截断产品成员', async () => {
    const base = dsl(['EVENT'], 'device.event.alarm')
    const productDsl: RuleDsl = {
      ...base,
      scope: { rootFact: 'product' },
      when: { ...base.when, source: 'product' },
    }
    const { dispatcher, runs } = harness([{ id: 'v-product', dsl: productDsl }])
    const result = await dispatcher.dispatchObserved({
      eventId: '9007199254740993',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { Severity: 500 },
    })
    expect(result.executed).toBe(1)
    expect(runs[0]).toMatchObject({
      versionId: 'v-product', mode: 'EVENT', nodeIds: ['3001'], limit: 10_000,
    })

    const telemetryBase = dsl(['EVENT'], 'device.telemetry.temperature')
    const telemetryProductDsl: RuleDsl = {
      ...telemetryBase,
      scope: { rootFact: 'product' },
      when: { ...telemetryBase.when, source: 'product' },
    }
    const telemetryHarness = harness([{ id: 'v-product-telemetry', dsl: telemetryProductDsl }])
    await telemetryHarness.dispatcher.dispatch(event)
    expect(telemetryHarness.runs[0]).toMatchObject({
      versionId: 'v-product-telemetry', mode: 'EVENT', nodeIds: ['3001'], limit: 10_000,
    })
  })

  test('推送样本作为本次 EVENT 事实覆盖，轮询事件仍由聚合 latest 提供', async () => {
    const first = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    await first.dispatcher.dispatch({
      ...event,
      samples: [{
        identifier: 'temperature',
        value: 92,
        quality: 'OK',
        sourceTimeMillis: 1_724_428_800_000,
      }],
    })
    expect(first.runs[0]?.facts).toEqual({ 'device.telemetry.temperature': 92 })

    // 轮询采集已经把值写进聚合 latest；事件总线不携带快照，不能凭空覆盖任何事实。
    const second = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    await second.dispatcher.dispatch(event)
    expect(second.runs[0]).not.toHaveProperty('facts')
  })

  test('推送样本里的 19 位整数按十进制原文进入规则事实', async () => {
    const { dispatcher, runs } = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    await dispatcher.dispatch({
      ...event,
      samples: [{
        identifier: 'serial',
        value: parseJsonPreservingNumbers('2080523674778288136'),
        quality: 'OK',
      }],
    })
    expect(runs[0]?.facts).toEqual({ 'device.telemetry.serial': '2080523674778288136' })
  })

  test('点位不匹配或无节点时不执行', async () => {
    const first = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    expect(await first.dispatcher.dispatch({ ...event, identifiers: ['pressure'] }))
      .toEqual({ scanned: 1, executed: 0, failed: 0 })
    expect(first.runs).toHaveLength(0)

    const second = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    expect(await second.dispatcher.dispatch({ ...event, identifiers: [] }))
      .toEqual({ scanned: 0, executed: 0, failed: 0 })
    expect(second.runs).toHaveLength(0)
  })

  test('单条执行失败不影响其他规则，并回传错误', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-bad', dsl: dsl(['EVENT']) },
      { id: 'v-good', dsl: dsl(['EVENT']) },
    ], ['v-bad'])
    const errors: string[] = []
    const result = await dispatcher.dispatch(event, (_error, versionId) => errors.push(versionId))
    expect(result).toEqual({ scanned: 2, executed: 1, failed: 1 })
    expect(runs).toHaveLength(2)
    expect(errors).toEqual(['v-bad'])
  })

  test('已提交事件只跑引用事件事实或其载荷字段的 EVENT 规则，并携带本次事实', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-payload', dsl: dsl(['EVENT'], 'device.event.alarm.Severity') },
      { id: 'v-other-event', dsl: dsl(['EVENT'], 'device.event.pressure') },
      { id: 'v-telemetry-only', dsl: dsl(['EVENT'], 'device.telemetry.temperature') },
      { id: 'v-schedule', dsl: dsl(['SCHEDULE'], 'device.event.alarm') },
    ])
    const result = await dispatcher.dispatchObserved({
      eventId: '9007199254740993',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: '2080523674778288136',
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: 1_900_000_000_000,
      receivedAtMillis: 1_900_000_000_100,
      data: { Severity: 500, Message: '泵过载' },
    })

    expect(result).toEqual({ scanned: 5, executed: 2, failed: 0 })
    expect(runs.map((run) => run.versionId)).toEqual(['v-event', 'v-payload'])
    for (const run of runs) {
      expect(run.mode).toBe('EVENT')
      expect(run.nodeIds).toEqual(['3001'])
      expect(run.tenantId).toBe('2080523674778288136')
      expect(run.facts).toEqual({
        'device.event.alarm': true,
        'device.event.alarm.Severity': 500,
        'device.event.alarm.Message': '泵过载',
      })
    }
  })

  test('条件事件的标量触发值进入规则事实，可被 .value 条件引用', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.high-pressure') },
      { id: 'v-value', dsl: dsl(['EVENT'], 'device.event.high-pressure.value') },
      { id: 'v-severity', dsl: dsl(['EVENT'], 'device.event.high-pressure.Severity') },
    ])
    const result = await dispatcher.dispatchObserved({
      eventId: '43',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'high-pressure',
      source: 'POLLING',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: 21,
    })

    // 只有引用“事件发生”或 `.value` 的版本执行；`.Severity` 是对象载荷字段，
    // 不能凭空出现在标量事件上。
    expect(result).toEqual({ scanned: 3, executed: 2, failed: 0 })
    expect(runs.map((run) => run.versionId)).toEqual(['v-event', 'v-value'])
    for (const run of runs) {
      expect(run.facts).toEqual({
        'device.event.high-pressure': true,
        'device.event.high-pressure.value': 21,
      })
    }
  })

  test('条件事件的 BigInt / rawJSON 触发值归一成十进制文本', () => {
    // 采集侧的条件事件把工程值直接放进 `data`，其中 64 位计数器可能是 BigInt
    // 或 `JSON.rawJSON` 标记。两种形状都必须变成十进制文本，规则记录才能序列化。
    const big = eventFactValues('serial', 2080523674778288136n)
    expect(big).toEqual({
      'device.event.serial': true,
      'device.event.serial.value': '2080523674778288136',
    })
    const raw = eventFactValues('serial', parseJsonPreservingNumbers('2080523674778288136'))
    expect(raw).toEqual({
      'device.event.serial': true,
      'device.event.serial.value': '2080523674778288136',
    })
    // 顶层标量经 `parseJsonPreservingIntegers()` 解析时原文记在临时 holder 上，
    // 扁平化后拿不到；这不是事件链的输入形状（条件事件来自驱动读数，不是请求体），
    // 对象载荷里的 19 位整数仍由既有用例证明保真。
    expect(() => JSON.stringify(big)).not.toThrow()
  })

  test('采集侧条件事件（POLLING）与原生订阅事件走同一派发入口', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.high-pressure') },
      { id: 'v-payload', dsl: dsl(['EVENT'], 'device.event.high-pressure.Severity') },
      { id: 'v-other', dsl: dsl(['EVENT'], 'device.event.other') },
    ])
    const result = await dispatcher.dispatchObserved({
      eventId: '42',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'high-pressure',
      source: 'POLLING',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { Severity: 500 },
    })

    // 来源字段只用于审计，不参与规则筛选：条件事件与 OPC UA / MQTT 事件同权。
    expect(result).toEqual({ scanned: 3, executed: 2, failed: 0 })
    expect(runs.map((run) => run.versionId)).toEqual(['v-event', 'v-payload'])
    for (const run of runs) {
      expect(run.mode).toBe('EVENT')
      // 对象载荷不产生 `.value`：形状由物模型 schema 决定，两种事实不能同时存在。
      expect(run.facts).toEqual({
        'device.event.high-pressure': true,
        'device.event.high-pressure.Severity': 500,
      })
    }
  })

  test('事件无节点或空键时不执行；标量载荷额外给出触发值', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-payload', dsl: dsl(['EVENT'], 'device.event.alarm.Severity') },
    ])
    const input = {
      eventId: '1',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: 'not-an-object',
    }
    expect(await dispatcher.dispatchObserved({ ...input, nodeId: '' }))
      .toEqual({ scanned: 0, executed: 0, failed: 0 })
    expect(await dispatcher.dispatchObserved({ ...input, key: '  ' }))
      .toEqual({ scanned: 0, executed: 0, failed: 0 })
    expect(await dispatcher.dispatchObserved(input)).toEqual({ scanned: 2, executed: 1, failed: 0 })
    // 标量载荷不是“没有载荷”：条件事件在这里发布工程值，规则要能写 `.value`。
    expect(runs[0]?.facts).toEqual({
      'device.event.alarm': true,
      'device.event.alarm.value': 'not-an-object',
    })
  })

  test('单条事件规则失败不影响其他规则，并回传版本编号', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-bad', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-good', dsl: dsl(['EVENT'], 'device.event.alarm.Severity') },
    ], ['v-bad'])
    const errors: string[] = []
    const result = await dispatcher.dispatchObserved({
      eventId: '1',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { Severity: 500 },
    }, (_error, versionId) => errors.push(versionId))
    expect(result).toEqual({ scanned: 2, executed: 1, failed: 1 })
    expect(runs).toHaveLength(2)
    expect(errors).toEqual(['v-bad'])
  })

  test('右侧字段引用与 IN/NOT_IN 字段引用也参与事件相关性筛选', async () => {
    // 求值器会把 `right` / `values` 里含点的字符串解析成字段路径。派发器若只看
    // `left`，这类规则会被判成「与本次事件无关」，永远等不到执行。
    const base = dsl(['EVENT'], 'device.event.alarm.value')
    const rightReferenced: RuleDsl = {
      ...base,
      when: {
        ...base.when,
        predicate: {
          type: 'CONDITION',
          left: 'device.event.alarm.value',
          operator: 'GT',
          right: 'device.event.alarm.Severity',
        },
      },
    }
    const valuesReferenced: RuleDsl = {
      ...base,
      when: {
        ...base.when,
        predicate: {
          type: 'CONDITION',
          left: 'device.status',
          operator: 'IN',
          values: ['ONLINE', 'device.event.alarm.Severity'],
        },
      },
    }
    const decimalLiteralOnly: RuleDsl = {
      ...base,
      when: {
        ...base.when,
        predicate: {
          type: 'CONDITION',
          left: 'device.event.other.value',
          operator: 'GT',
          right: '0.30',
        },
      },
    }
    const { dispatcher, runs } = harness([
      { id: 'v-right', dsl: rightReferenced },
      { id: 'v-values', dsl: valuesReferenced },
      { id: 'v-decimal', dsl: decimalLiteralOnly },
    ])
    const result = await dispatcher.dispatchObserved({
      eventId: '77',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { value: 500, Severity: 400 },
    })

    // 两条右侧引用规则都要执行；只引用其它事件且右值是十进制字面量的规则不能
    // 因为 `0.30` 含点而被误判成本次事件相关。
    expect(result).toEqual({ scanned: 3, executed: 2, failed: 0 })
    expect(runs.map((run) => run.versionId)).toEqual(['v-right', 'v-values'])
  })

  test('事件租户原样传给版本查询和规则执行，19 位编号不经过 number', async () => {
    const { dispatcher, runs, tenantQueries } = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    await dispatcher.dispatch({ ...event, tenantId: LARGE_TENANT })
    expect(tenantQueries).toEqual([LARGE_TENANT])
    expect(runs).toHaveLength(1)
    expect(runs[0]?.tenantId).toBe(LARGE_TENANT)
    expect(typeof runs[0]?.tenantId).toBe('string')
  })

  test('状态跃迁只跑引用 device.status 的 EVENT 规则，facts 带本次新状态并收窄节点', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-status', dsl: dsl(['EVENT'], 'device.status') },
      { id: 'v-telemetry', dsl: dsl(['EVENT'], 'device.telemetry.temperature') },
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-schedule', dsl: dsl(['SCHEDULE'], 'device.status') },
    ])
    const result = await dispatcher.dispatchStatus({
      nodeId: '3001',
      deviceId: '2001',
      tenantId: LARGE_TENANT,
      oldStatus: 'OFFLINE',
      newStatus: 'ONLINE',
      atMillis: 1_900_000_000_000,
    })
    expect(result).toEqual({ scanned: 4, executed: 1, failed: 0 })
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({
      versionId: 'v-status',
      mode: 'EVENT',
      nodeIds: ['3001'],
      tenantId: LARGE_TENANT,
      facts: { 'device.status': 'ONLINE' },
    })
  })

  test('状态事件无节点时不执行；单条失败不影响其他规则', async () => {
    const { dispatcher, runs } = harness([
      { id: 'v-bad', dsl: dsl(['EVENT'], 'device.status') },
      { id: 'v-good', dsl: dsl(['EVENT'], 'device.status') },
    ], ['v-bad'])
    const empty = await dispatcher.dispatchStatus({
      nodeId: '',
      deviceId: '2001',
      tenantId: null,
      oldStatus: 'ONLINE',
      newStatus: 'OFFLINE',
      atMillis: 1,
    })
    expect(empty).toEqual({ scanned: 0, executed: 0, failed: 0 })
    const errors: string[] = []
    const result = await dispatcher.dispatchStatus({
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      oldStatus: 'ONLINE',
      newStatus: 'OFFLINE',
      atMillis: 1,
    }, (_error, versionId) => errors.push(versionId))
    expect(result).toEqual({ scanned: 2, executed: 1, failed: 1 })
    expect(runs).toHaveLength(2)
    expect(errors).toEqual(['v-bad'])
    expect(runs[1]?.facts).toEqual({ 'device.status': 'OFFLINE' })
  })
})

describe('事件载荷保真', () => {
  test('JSON.rawJSON 标记只生成载荷字段，不暴露 rawJSON 伪字段', () => {
    const data = parseJsonPreservingNumbers('{"id":2080523674778288136,"ok":500}')
    const facts = eventFactValues('alarm', data)
    expect(facts).toEqual({
      'device.event.alarm': true,
      'device.event.alarm.id': '2080523674778288136',
      'device.event.alarm.ok': 500,
    })
  })

  test('19 位整数旁表原文进入事实；普通字段与字符串保持原形', () => {
    const data = parseJsonPreservingIntegers('{"id":2080523674778288136,"message":"泵过载"}')
    const facts = eventFactValues('alarm', data)
    expect(facts).toEqual({
      'device.event.alarm': true,
      'device.event.alarm.id': '2080523674778288136',
      'device.event.alarm.message': '泵过载',
    })
  })

  test('BigInt 与嵌套旁表同样归一，嵌套原文仍按十进制文本保留', () => {
    const data = parseJsonPreservingIntegers('{"nested":{"id":2080523674778288136},"items":[1,2]}') as Record<string, unknown>
    const facts = eventFactValues('alarm', {
      ...data,
      big: 2080523674778288136n,
    })
    expect(facts).toEqual({
      'device.event.alarm': true,
      'device.event.alarm.nested': { id: '2080523674778288136' },
      'device.event.alarm.items': [1, 2],
      'device.event.alarm.big': '2080523674778288136',
    })
    expect(() => JSON.stringify(facts)).not.toThrow()
  })
})

describe('已提交事件派发与重复投递', () => {
  const input = {
    eventId: '9007199254740993',
    nodeId: '3001',
    deviceId: '2001',
    tenantId: '2080523674778288136',
    key: 'alarm',
    source: 'opcua',
    sourceTimeMillis: null,
    receivedAtMillis: 1,
    data: { Severity: 500 },
  } as const

  describe('事件来源通道事实', () => {
    test('实际主题进入独立元数据事实，与载荷同名字段互不覆盖', () => {
      const facts = eventFactValues('alarm', { sourceChannel: 'payload-value', 'eventMeta.sourceChannel': 'literal-key', eventMeta: { sourceChannel: 'nested' }, Severity: 500 }, 'plant/pump-1/alarm')
      expect(facts).toEqual({
        'device.event.alarm': true,
        'device.eventMeta.alarm.sourceChannel': 'plant/pump-1/alarm',
        'device.event.alarm.sourceChannel': 'payload-value',
        'device.event.alarm.eventMeta.sourceChannel': 'literal-key',
        'device.event.alarm.eventMeta': { sourceChannel: 'nested' },
        'device.event.alarm.Severity': 500,
      })
    })

    test('没有实际主题时不生成元数据事实，保持旧事件形状', () => {
      expect(eventFactValues('alarm', { Severity: 500 })).toEqual({
        'device.event.alarm': true,
        'device.event.alarm.Severity': 500,
      })
      expect(eventFactValues('alarm', { Severity: 500 }, '')).toEqual({
        'device.event.alarm': true,
        'device.event.alarm.Severity': 500,
      })
    })

    test('实时派发的事实可由真条件求值按实际主题区分，载荷同名字段不参与判断', async () => {
      const versions = [
        { id: 'v-pump-1', dsl: dsl(['EVENT'], 'device.eventMeta.alarm.sourceChannel', 'EQ', 'plant/pump-1/alarm') },
        { id: 'v-pump-2', dsl: dsl(['EVENT'], 'device.eventMeta.alarm.sourceChannel', 'EQ', 'plant/pump-2/alarm') },
      ]
      const { dispatcher, runs } = harness(versions)
      const result = await dispatcher.dispatchObserved({
        ...input,
        sourceChannel: 'plant/pump-1/alarm',
        data: { sourceChannel: 'payload-value', 'eventMeta.sourceChannel': 'literal-key', eventMeta: { sourceChannel: 'nested' }, Severity: 500 },
      })

      // 派发器只负责把相关版本交给引擎，两条都引用了同一个元数据事实，因此
      // 都会进入真实求值；区别由条件结果决定，而不是用桩假装引擎不执行。
      expect(result).toEqual({ scanned: 2, executed: 2, failed: 0 })
      expect(runs.map((run) => run.versionId)).toEqual(['v-pump-1', 'v-pump-2'])
      const facts = runs[0]?.facts as Record<string, unknown>
      expect(facts['device.eventMeta.alarm.sourceChannel']).toBe('plant/pump-1/alarm')
      expect(facts['device.event.alarm.sourceChannel']).toBe('payload-value')
      expect(evaluateCondition(
        'device.eventMeta.alarm.sourceChannel', 'EQ', 'plant/pump-1/alarm', undefined, facts,
      )).toBe(true)
      expect(evaluateCondition(
        'device.eventMeta.alarm.sourceChannel', 'EQ', 'plant/pump-2/alarm', undefined, facts,
      )).toBe(false)
      expect(evaluateCondition(
        'device.event.alarm.sourceChannel', 'EQ', 'plant/pump-1/alarm', undefined, facts,
      )).toBe(false)
    })
  })

  test('同一 eventId 顺序重放时成功版本不再执行，规则库新版本仍参与', async () => {
    const versions: Array<{ id: string; dsl: RuleDsl }> = [
      { id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') },
    ]
    const runs: Array<Record<string, unknown>> = []
    const ledger = new MemoryEventLedger()
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    const first = await dispatcher.dispatchObserved(input)
    expect(first).toEqual({ scanned: 1, executed: 1, failed: 0 })
    // 重放时已成功的版本跳过；新发布的版本应参与这条事件。
    versions.push({ id: 'v-new', dsl: dsl(['EVENT'], 'device.event.alarm') })
    const second = await dispatcher.dispatchObserved(input)
    expect(second).toEqual({ scanned: 2, executed: 1, failed: 0 })
    expect(runs.map((run) => run.versionId)).toEqual(['v-event', 'v-new'])
    // 第三次重放两个版本都已成功，不再执行。
    const third = await dispatcher.dispatchObserved(input)
    expect(third).toEqual({ scanned: 2, executed: 0, failed: 0 })
    expect(runs).toHaveLength(2)
  })

  test('实时派发成功后才标记事件完成，失败与延后留待补扫', async () => {
    const successful = harness([{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }])
    await successful.dispatcher.dispatchObserved(input)
    expect(successful.marked).toEqual([input.eventId])

    const failed = harness(
      [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }],
      ['v-event'],
    )
    await failed.dispatcher.dispatchObserved(input)
    expect(failed.marked).toEqual([])

    const busy = harness([{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }])
    busy.dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }],
        claimEventVersion: async () => 'busy',
        completeEventVersion: async () => true,
        releaseEventVersion: async () => true,
        markObservedEventDispatched: async (eventId: string) => {
          busy.marked.push(eventId)
          return true
        },
      } as never,
      { run: async () => undefined } as never,
    )
    const deferred = await busy.dispatcher.dispatchObserved(input)
    expect(deferred.deferred).toBe(1)
    expect(busy.marked).toEqual([])
  })

  test('零命中也写完成标记，避免没有相关规则的事件永久占用补扫池', async () => {
    const unrelated = harness([
      { id: 'v-other', dsl: dsl(['EVENT'], 'device.event.pressure') },
    ])
    const result = await unrelated.dispatcher.dispatchObserved(input)
    expect(result).toEqual({ scanned: 1, executed: 0, failed: 0 })
    expect(unrelated.marked).toEqual([input.eventId])
  })

  test('实时派发标记写回失败时向调用方报错，不把未持久化的事件当作完成', async () => {
    const failed = harness([{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }])
    failed.failMark.value = true
    await expect(failed.dispatcher.dispatchObserved(input))
      .rejects.toThrow('事件派发标记失败')
  })

  test('同一 eventId 并发投递共享一次在途执行', async () => {
    const { dispatcher, runs, tenantQueries } = harness(
      [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }],
      [],
      10,
    )
    const [first, second] = await Promise.all([
      dispatcher.dispatchObserved(input),
      dispatcher.dispatchObserved(input),
    ])
    expect(first).toEqual(second)
    expect(tenantQueries).toHaveLength(1)
    expect(runs).toHaveLength(1)
  })

  test('不同 eventId 仍分别执行', async () => {
    const { dispatcher, runs } = harness([{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }])
    await dispatcher.dispatchObserved(input)
    await dispatcher.dispatchObserved({ ...input, eventId: '9007199254740994' })
    expect(runs).toHaveLength(2)
  })

  test('并发投递期间失败的版本，后续重放仍会重试', async () => {
    // 第一次与第二次投递共享同一轮；失败版本不应因此被当作已完成。
    let healthy = false
    const runs: string[] = []
    const ledger = new MemoryEventLedger()
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => {
          await Bun.sleep(5)
          return [{ id: 'v-bad', dsl: dsl(['EVENT'], 'device.event.alarm') }]
        },
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      {
        run: async (input: { versionId: string }) => {
          runs.push(input.versionId)
          if (!healthy) throw new Error('规则执行失败')
        },
      } as never,
    )
    const [first, second] = await Promise.all([
      dispatcher.dispatchObserved(input),
      dispatcher.dispatchObserved(input),
    ])
    expect(first).toEqual({ scanned: 1, executed: 0, failed: 1 })
    expect(second).toEqual(first)
    expect(runs).toHaveLength(1)

    healthy = true
    expect(await dispatcher.dispatchObserved(input)).toEqual({ scanned: 1, executed: 1, failed: 0 })
    expect(runs).toEqual(['v-bad', 'v-bad'])
  })

  test('部分版本失败后重放只重试失败版本，修好后不再执行', async () => {
    // 两条规则命中同一事件：第一次 v-bad 失败、v-good 成功。整条事件若按完成
    // 折叠，v-bad 永远不会重试；整条重跑又会重复写 v-good 的告警与执行记录。
    const versionList = [
      { id: 'v-bad', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-good', dsl: dsl(['EVENT'], 'device.event.alarm') },
    ]
    let badHealthy = false
    const runs: string[] = []
    const errors: string[] = []
    const ledger = new MemoryEventLedger()
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versionList,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      {
        run: async (input: { versionId: string }) => {
          runs.push(input.versionId)
          if (input.versionId === 'v-bad' && !badHealthy) throw new Error('规则执行失败')
        },
      } as never,
    )
    const first = await dispatcher.dispatchObserved(input, (_error, versionId) => errors.push(versionId))
    expect(first).toEqual({ scanned: 2, executed: 1, failed: 1 })
    expect(runs).toEqual(['v-bad', 'v-good'])
    expect(errors).toEqual(['v-bad'])

    // 失败版本仍是坏的：只重试它，成功版本不重复执行。
    const second = await dispatcher.dispatchObserved(input, (_error, versionId) => errors.push(versionId))
    expect(second).toEqual({ scanned: 2, executed: 0, failed: 1 })
    expect(runs).toEqual(['v-bad', 'v-good', 'v-bad'])
    expect(errors).toEqual(['v-bad', 'v-bad'])

    // 修好后重试一次即成功；之后再重放两个版本都不执行。
    badHealthy = true
    const third = await dispatcher.dispatchObserved(input)
    expect(third).toEqual({ scanned: 2, executed: 1, failed: 0 })
    expect(runs).toEqual(['v-bad', 'v-good', 'v-bad', 'v-bad'])
    const fourth = await dispatcher.dispatchObserved(input)
    expect(fourth).toEqual({ scanned: 2, executed: 0, failed: 0 })
    expect(runs).toHaveLength(4)
  })

  test('失败版本重试成功后进入成功集合，不再被后续重放触发', async () => {
    let healthy = false
    const runs: string[] = []
    const ledger = new MemoryEventLedger()
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => [{ id: 'v-bad', dsl: dsl(['EVENT'], 'device.event.alarm') }],
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      {
        run: async (input: { versionId: string }) => {
          runs.push(input.versionId)
          if (!healthy) throw new Error('规则执行失败')
        },
      } as never,
    )
    expect(await dispatcher.dispatchObserved(input)).toEqual({ scanned: 1, executed: 0, failed: 1 })
    healthy = true
    expect(await dispatcher.dispatchObserved(input)).toEqual({ scanned: 1, executed: 1, failed: 0 })
    expect(await dispatcher.dispatchObserved(input)).toEqual({ scanned: 1, executed: 0, failed: 0 })
    expect(runs).toEqual(['v-bad', 'v-bad'])
  })

  test('进程缓存淘汰后，数据库账本仍阻止已成功版本重放', async () => {
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const make = () => new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: { versionId: string }) => { runs.push(input.versionId) } } as never,
    )
    const first = make()
    // 写入比 4096 条上限多一条，最早的编号应从进程缓存淘汰。
    for (let index = 0; index <= 4096; index += 1) {
      await first.dispatchObserved({ ...input, eventId: String(index + 1) })
    }
    await first.dispatchObserved({ ...input, eventId: '4097' })
    expect(runs).toHaveLength(4097)
    // 缓存淘汰后同一编号再进同一个派发器，数据库账本仍应挡住。
    expect(await first.dispatchObserved({ ...input, eventId: '1' }))
      .toEqual({ scanned: 1, executed: 0, failed: 0 })
    expect(runs).toHaveLength(4097)
  })

  test('进程重启后同一 eventId 已成功版本仍不重放', async () => {
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const make = () => new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: { versionId: string }) => { runs.push(input.versionId) } } as never,
    )
    expect((await make().dispatchObserved(input)).executed).toBe(1)
    expect(await make().dispatchObserved(input)).toEqual({ scanned: 1, executed: 0, failed: 0 })
    expect(runs).toEqual(['v-event'])
  })

  test('另一实例持有未过期租约时记为延后，租约过期后可接手', async () => {
    const ledger = new MemoryEventLedger()
    ledger.seedClaim(input.eventId, 'v-event', 'other-instance', Date.now() + 60_000)
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const make = () => new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: { versionId: string }) => { runs.push(input.versionId) } } as never,
    )
    // 延后必须单独计数：补扫不能把它当成“本批已全部结束”，否则持租约实例
    // 崩溃后事件会被游标越过。
    expect(await make().dispatchObserved(input))
      .toEqual({ scanned: 1, executed: 0, failed: 0, deferred: 1 })
    expect(runs).toHaveLength(0)
    ledger.expire(input.eventId, 'v-event')
    expect(await make().dispatchObserved(input)).toEqual({ scanned: 1, executed: 1, failed: 0 })
    expect(runs).toEqual(['v-event'])
  })

  test('同一事件中已完成、延后与可执行版本分别计数', async () => {
    const ledger = new MemoryEventLedger()
    const first = {
      eventId: '9007199254740993',
      nodeId: '3001',
      deviceId: '2001',
      tenantId: null,
      key: 'alarm',
      source: 'opcua',
      sourceTimeMillis: null,
      receivedAtMillis: 1,
      data: { Severity: 500 },
    } as const
    const versions = [
      { id: 'v-busy', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-done', dsl: dsl(['EVENT'], 'device.event.alarm') },
      { id: 'v-run', dsl: dsl(['EVENT'], 'device.event.alarm') },
    ]
    ledger.seedClaim(first.eventId, 'v-busy', 'other-instance', Date.now() + 60_000)
    ledger.seedClaim(first.eventId, 'v-done', 'other-instance', Date.now() + 60_000)
    await expect(ledger.complete({
      observedEventId: first.eventId,
      ruleVersionId: 'v-done',
      claimToken: 'other-instance',
    })).resolves.toBe(true)
    const runs: string[] = []
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: { versionId: string }) => { runs.push(input.versionId) } } as never,
    )

    expect(await dispatcher.dispatchObserved(first))
      .toEqual({ scanned: 3, executed: 1, failed: 0, deferred: 1 })
    expect(runs).toEqual(['v-run'])
  })

  test('补扫批次汇总延后计数，且不因延后跳过后续事件', async () => {
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    ledger.seedClaim(input.eventId, 'v-event', 'other-instance', Date.now() + 60_000)
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (run: { nodeIds: readonly string[] }) => { runs.push(run.nodeIds[0] ?? '') } } as never,
    )

    const result = await dispatcher.replayObserved([
      input,
      { ...input, eventId: '9007199254740994', nodeId: '3002' },
    ])

    expect(result).toEqual({ scanned: 2, executed: 1, failed: 0, deferred: 1 })
    expect(runs).toEqual(['3002'])
  })

  test('补扫批次中前一条事件失败后，后续事件仍然派发并各自汇总计数', async () => {
    // 失败事件不能打断整批：若在首条失败处停止，只要它的某个规则版本持续报错，
    // 同批后续事件就永远不会派发，补扫游标也会一直停在首条编号重试。
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      {
        run: async (run: { nodeIds: readonly string[] }) => {
          const nodeId = run.nodeIds[0] ?? ''
          runs.push(nodeId)
          if (nodeId === '3001') throw new Error('首条事件规则执行失败')
        },
      } as never,
    )

    const result = await dispatcher.replayObserved([
      input,
      { ...input, eventId: '9007199254740994', nodeId: '3002' },
    ])

    // 两条都进入了派发；首条失败计数保留，但第二条已成功执行。
    expect(runs).toEqual(['3001', '3002'])
    expect(result).toEqual({ scanned: 2, executed: 1, failed: 1 })
  })

  test('补扫批次中单条事件的租约写入抛错后，后续事件仍然派发', async () => {
    // 版本查询与租约写入都可能抛出事件级异常。这个异常没有可归属的规则版本，
    // 但同样不能打断整批：否则首条事件的一次瞬时数据库错误会让后续事件一直
    // 等到它恢复，补扫游标也停在首条编号。
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const errors: Array<{ readonly versionId: string; readonly message: string }> = []
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: async (claim: {
          observedEventId: string
          ruleVersionId: string
          claimToken: string
          leaseMillis: number
        }) => {
          if (claim.observedEventId === input.eventId) throw new Error('租约写入失败')
          return await ledger.claim(claim)
        },
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (run: { nodeIds: readonly string[] }) => { runs.push(run.nodeIds[0] ?? '') } } as never,
    )

    const result = await dispatcher.replayObserved([
      input,
      { ...input, eventId: '9007199254740994', nodeId: '3002' },
    ], (error, versionId) => {
      errors.push({ versionId, message: error instanceof Error ? error.message : String(error) })
    })

    // 首条事件失败但第二条照常执行；事件级异常没有版本可归属，版本位是空串。
    expect(runs).toEqual(['3002'])
    expect(result).toEqual({ scanned: 1, executed: 1, failed: 1 })
    expect(errors).toEqual([{ versionId: '', message: '租约写入失败' }])
  })

  test('补扫批次中版本查询抛错时也按单条事件隔离', async () => {
    // 与租约写入同属事件级异常：版本查询失败时 `scanned` 无法确定，但后续
    // 事件的查询仍应继续，不能把一次瞬时读失败扩散成整批停摆。
    const ledger = new MemoryEventLedger()
    const queries: string[] = []
    const runs: string[] = []
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async (tenantId: string | null) => {
          queries.push(String(tenantId))
          if (tenantId === input.tenantId) throw new Error('版本查询失败')
          return [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
        },
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (run: { nodeIds: readonly string[] }) => { runs.push(run.nodeIds[0] ?? '') } } as never,
    )

    const result = await dispatcher.replayObserved([
      input,
      { ...input, eventId: '9007199254740994', nodeId: '3002', tenantId: '7' },
    ])

    expect(queries).toEqual([input.tenantId, '7'])
    expect(runs).toEqual(['3002'])
    expect(result).toEqual({ scanned: 1, executed: 1, failed: 1 })
  })

  test('空 eventId 与异常编号仍执行但不写持久账本', async () => {
    const ledger = new MemoryEventLedger()
    const versions = [{ id: 'v-event', dsl: dsl(['EVENT'], 'device.event.alarm') }]
    const runs: string[] = []
    const dispatcher = new RuleEventDispatcher(
      {
        activeVersions: async () => versions,
        claimEventVersion: ledger.claim,
        completeEventVersion: ledger.complete,
        releaseEventVersion: ledger.release,
        markObservedEventDispatched: async () => undefined,
      } as never,
      { run: async (input: { versionId: string }) => { runs.push(input.versionId) } } as never,
    )
    expect((await dispatcher.dispatchObserved({ ...input, eventId: '' })).executed).toBe(1)
    expect((await dispatcher.dispatchObserved({ ...input, eventId: 'not-a-number' })).executed).toBe(1)
    expect(runs).toHaveLength(2)
    expect(ledger.size).toBe(0)
  })
})
