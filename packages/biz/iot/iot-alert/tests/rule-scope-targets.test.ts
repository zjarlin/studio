/**
 * 作用产品/设备必须真正缩小规则执行范围，而不只是过滤下拉显示。
 */
import { describe, expect, test } from 'bun:test'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import type { RuleDsl, RuleScopeTargetSelection } from '../shared/index.ts'

type Row = Record<string, unknown>

interface Query { readonly sql: string; readonly bindings: readonly unknown[] }

function harness(targets: RuleScopeTargetSelection | null, status: unknown = 'OFFLINE'): {
  service: RuleEngineService
  queries: Query[]
  facts: Row[]
} {
  const queries: Query[] = []
  const facts: Row[] = []
  const dsl: RuleDsl = {
    dslVersion: '1.0',
    ruleCode: 'scope_test',
    name: '作用对象测试',
    scope: { rootFact: 'device', targets },
    when: {
      type: 'CONDITION', source: 'device',
      predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
    },
    then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
    triggerModes: ['SCHEDULE'], testSamples: [],
  }
  const db = {
    connection: () => ({
      dialect: 'postgres' as const,
      placeholder: 'numbered' as const,
      transaction: async (work: (session: { query: () => Promise<{ rows: Row[] }> }) => Promise<void>) =>
        await work({ query: async () => ({ rows: [] }) }),
    }),
    query: async (sql: string, bindings: readonly unknown[] = []) => {
      queries.push({ sql, bindings })
      if (sql.includes('JOIN iot_model_document') || sql.includes('FROM iot_aggregate_latest l')) {
        return { rows: [], rowCount: 0 }
      }
      if (sql.includes('JOIN iot_product')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM iot_device d')) {
        return {
          rows: [{ device_id: '2001', name: '1号泵', device_key: 'PUMP-001', status, product_id: '1001', node_id: '3001' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const store = {
    version: async () => ({ id: 'v1', ruleCode: 'scope_test', name: '作用对象测试', dsl }),
    updateEpisode: async (_input: unknown) => null,
    saveExecution: async (input: { readonly facts: Row }) => {
      facts.push(input.facts)
      return input
    },
  }
  return {
    service: new RuleEngineService(db as never, {} as never, store as never,
      { appendInSession: async () => '1' } as never, { dispatch: async () => undefined } as never),
    queries,
    facts,
  }
}

async function run(h: ReturnType<typeof harness>, nodeIds?: readonly string[]): Promise<Query> {
  await h.service.run({
    versionId: 'v1',
    from: '2026-01-01T00:00:00Z',
    to: '2026-01-02T00:00:00Z',
    mode: 'SCHEDULE',
    ...(nodeIds === undefined ? {} : { nodeIds }),
  })
  const query = h.queries.find((item) => item.sql.includes('FROM iot_device d'))
  if (query === undefined) throw new Error('未捕获设备查询')
  return query
}

describe('作用产品/设备参与规则执行', () => {
  test('未选对象时扫描全部设备', async () => {
    const h = harness(null)
    const query = await run(h)
    expect(query.sql).not.toContain('EXISTS')
    expect(query.sql).not.toContain('CAST(n.id AS TEXT) IN')
    expect(query.sql).not.toContain('?')
    expect(query.bindings).toEqual(['iot_device', 10000])
  })

  test('选设备时按 iot_node.id 过滤', async () => {
    const h = harness({ productIds: [], deviceIds: ['3001'] })
    const query = await run(h)
    expect(query.sql).toContain('CAST(n.id AS TEXT) IN ($2)')
    expect(query.bindings).toEqual(['iot_device', '3001', 10000])
    expect(query.sql).not.toContain('?')
  })

  test('选产品时按 PRODUCT 边过滤，参数按 SQL 顺序绑定', async () => {
    const h = harness({ productIds: ['9001'], deviceIds: [] })
    const query = await run(h)
    expect(query.sql).toContain("pr.relation = 'PRODUCT'")
    expect(query.sql).toContain('CAST(pr.to_node_id AS TEXT) IN ($2)')
    expect(query.bindings).toEqual(['iot_device', '9001', 10000])
  })

  test('产品与设备同时选择时取并集', async () => {
    const h = harness({ productIds: ['9001'], deviceIds: ['3001'] })
    const query = await run(h)
    expect(query.sql).toContain(' OR ')
    expect(query.bindings).toEqual(['iot_device', '3001', '9001', 10000])
  })

  test('EVENT 节点过滤是交集，不能被作用对象的 OR 绕过', async () => {
    const h = harness({ productIds: [], deviceIds: ['9999'] })
    const query = await run(h, ['3001'])
    expect(query.sql).toContain('AND (CAST(n.id AS TEXT) IN ($2)) AND CAST(n.id AS TEXT) IN ($3)')
    expect(query.bindings).toEqual(['iot_device', '9999', '3001', 10000])
    expect(query.sql).not.toContain('?')
  })

  test('设备编码取 device_key 而不是 name', async () => {
    const h = harness(null)
    await run(h)
    expect(h.facts[0]?.['device.code']).toBe('PUMP-001')
    expect(h.facts[0]?.['device.name']).toBe('1号泵')
  })

  test('状态按 JVM 口径归一：整数 1/0 变成 ONLINE/OFFLINE', async () => {
    const online = harness(null, 1)
    await run(online)
    expect(online.facts[0]?.['device.status']).toBe('ONLINE')
    expect(online.facts[0]?.['status']).toBe('ONLINE')

    const offline = harness(null, 0)
    await run(offline)
    expect(offline.facts[0]?.['device.status']).toBe('OFFLINE')

    const unknown = harness(null, 'CUSTOM')
    await run(unknown)
    expect(unknown.facts[0]?.['device.status']).toBe('UNKNOWN')
  })
})
