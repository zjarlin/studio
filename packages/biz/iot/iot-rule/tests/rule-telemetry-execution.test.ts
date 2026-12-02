/**
 * 规则执行链路回归：catalog 里的物模型属性必须在 run 时能取到真实遥测值。
 *
 * 以前 loadContexts 只查 iot_device 的本体字段，规则即使用了目录里的字段也永远
 * 求值为 false；这里用 fake DB 走完 catalog → compiler → run，断言遥测进入 facts。
 */
import { describe, expect, test } from 'bun:test'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import type { RuleDsl } from '../shared/index.ts'

type Row = Record<string, unknown>

const dsl: RuleDsl = {
  dslVersion: '1.0',
  ruleCode: 'temp_high',
  name: '温度过高',
  scope: { rootFact: 'device' },
  when: {
    type: 'CONDITION',
    source: 'device',
    predicate: { type: 'CONDITION', left: 'device.telemetry.temperature', operator: 'GT', right: 80 },
  },
  then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
  triggerModes: ['SCHEDULE'],
  testSamples: [],
}

function harness(value: string): {
  service: RuleEngineService
  captured: Array<{ readonly facts: Row; readonly matched: boolean }>
  seen: string[]
  seenParams: ReadonlyArray<readonly unknown[]>
} {
  const seen: string[] = []
  const seenParams: unknown[][] = []
  const captured: Array<{ readonly facts: Row; readonly matched: boolean }> = []
  const document = JSON.stringify({ properties: { temperature: { title: '温度', type: 'number' } } })
  const db = {
    connection: () => ({
      dialect: 'postgres' as const,
      placeholder: 'numbered' as const,
      transaction: async (work: (session: { query: () => Promise<{ rows: Row[] }> }) => Promise<void>) =>
        await work({ query: async () => ({ rows: [] }) }),
    }),
    query: async (sql: string, params: readonly unknown[] = []) => {
      seen.push(sql)
      seenParams.push([...params])
      if (sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm')) {
        return { rows: [{ n: 0 }], rowCount: 1 }
      }
      if (sql.includes('JOIN iot_model_document') && sql.includes('COMPONENT')) return { rows: [], rowCount: 0 }
      if (sql.includes('JOIN iot_model_document')) {
        return { rows: [{ node_id: '1001', document }], rowCount: 1 }
      }
      if (sql.includes('FROM iot_aggregate_latest l')) {
        if (sql.includes('WHERE')) {
          return { rows: [{ node_id: '3001', identifier: 'temperature', value }], rowCount: 1 }
        }
        return { rows: [], rowCount: 0 }
      }
      if (sql.includes('JOIN iot_product')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM iot_device d')) {
        return {
          rows: [{ device_id: '2001', name: '1号泵', status: 1, product_id: '1001', node_id: '3001' }],
          rowCount: 1,
        }
      }
      return { rows: [], rowCount: 0 }
    },
  }
  const store = {
    version: async () => ({ id: 'v1', ruleCode: 'temp_high', name: '温度过高', dsl }),
    saveExecution: async (input: { readonly facts: Row; readonly matched: boolean }) => {
      captured.push({ facts: input.facts, matched: input.matched })
      return input
    },
  }
  const outbox = { append: async () => undefined }
  const notification = { dispatch: async () => undefined }
  const service = new RuleEngineService(db as never, {} as never, store as never, outbox as never, notification as never)
  return { service, captured, seen, seenParams }
}

describe('规则执行：动态物模型字段取真实遥测值', () => {
  test('run 把 iot_aggregate_latest 的最新值装进 facts，未越阈值不建告警', async () => {
    const { service, captured, seen } = harness('60')
    const result = await service.run({ versionId: 'v1', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z', mode: 'SCHEDULE' })

    for (const sql of seen) expect(sql).not.toContain('?')
    expect(result.alarmsCreated).toBe(0)
    expect(captured).toHaveLength(1)
    expect(captured[0]?.matched).toBe(false)
    expect(captured[0]?.facts['device.telemetry.temperature']).toBe(60)
    expect(captured[0]?.facts['device.name']).toBe('1号泵')

    const deviceSql = seen.find((sql) => sql.includes('FROM iot_device d'))
    expect(deviceSql).toContain('CAST(d.id AS TEXT)')
    expect(deviceSql).not.toContain('CAST(device_id AS TEXT)')
    const latestSql = seen.find((sql) => sql.includes('WHERE') && sql.includes('iot_aggregate_latest'))
    expect(latestSql).toContain('IN ($')
  })

  test('遥测越阈值时命中；告警幂等查询在 PG 下用 $1/$2 且绑定顺序正确', async () => {
    const { service, captured, seen, seenParams } = harness('95')
    const result = await service.run({ versionId: 'v1', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z', mode: 'SCHEDULE' })
    expect(captured[0]?.matched).toBe(true)
    expect(result.executions).toHaveLength(1)

    const countIndex = seen.findIndex((sql) => sql.includes('SELECT COUNT(*) AS n FROM iot_fault_alarm'))
    expect(countIndex).toBeGreaterThan(-1)
    const countSql = seen[countIndex] as string
    expect(countSql).toContain('rule_code = $1')
    expect(countSql).toContain('device_id = $2')
    expect(seenParams[countIndex]).toEqual(['temp_high', '2001'])
  })
})
