/**
 * EVENT 触发：只有勾选 EVENT、且条件引用了本批遥测点位的当前发布版本才执行，
 * 并把执行范围收窄到发生变化的图节点。单条失败不影响同批其他规则。
 */
import { describe, expect, test } from 'bun:test'
import { RuleEventDispatcher, type RuleTelemetryEvent } from '../backend/service/rule-event-dispatcher.ts'
import type { RuleDsl } from '../shared/index.ts'

const LARGE_TENANT = '9223372036854775807'

function dsl(modes: string[], field = 'device.telemetry.temperature'): RuleDsl {
  return {
    dslVersion: '1.0',
    ruleCode: 'event_rule',
    name: '事件规则',
    scope: { rootFact: 'device' },
    when: {
      type: 'CONDITION',
      source: 'device',
      predicate: { type: 'CONDITION', left: field, operator: 'GT', right: 80 },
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
): {
  dispatcher: RuleEventDispatcher
  runs: Array<Record<string, unknown>>
  errors: string[]
  tenantQueries: Array<string | null>
} {
  const runs: Array<Record<string, unknown>> = []
  const errors: string[] = []
  const tenantQueries: Array<string | null> = []
  const dispatcher = new RuleEventDispatcher(
    {
      activeVersions: async (tenantId: string | null) => {
        tenantQueries.push(tenantId)
        return versions
      },
    } as never,
    {
      run: async (input: Record<string, unknown>) => {
        runs.push(input)
        if (failIds.includes(String(input.versionId))) throw new Error('规则执行失败')
      },
    } as never,
  )
  return { dispatcher, runs, errors, tenantQueries }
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
    expect(runs[0]).toMatchObject({ versionId: 'v-event', mode: 'EVENT', nodeIds: ['3001'] })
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

  test('事件无节点、空键或载荷不是对象时安全退化为只声明事件发生', async () => {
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
    expect(runs[0]?.facts).toEqual({ 'device.event.alarm': true })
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

  test('事件租户原样传给版本查询和规则执行，19 位编号不经过 number', async () => {
    const { dispatcher, runs, tenantQueries } = harness([{ id: 'v-event', dsl: dsl(['EVENT']) }])
    await dispatcher.dispatch({ ...event, tenantId: LARGE_TENANT })
    expect(tenantQueries).toEqual([LARGE_TENANT])
    expect(runs).toHaveLength(1)
    expect(runs[0]?.tenantId).toBe(LARGE_TENANT)
    expect(typeof runs[0]?.tenantId).toBe('string')
  })
})
