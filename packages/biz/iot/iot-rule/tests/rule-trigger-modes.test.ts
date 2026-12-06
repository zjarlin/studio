import { describe, expect, test } from 'bun:test'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import { RuleScheduler, RULE_SCHEDULER_LOCK_KEY } from '../backend/service/rule-scheduler.ts'
import { RuleStore } from '../backend/service/rule-store.ts'

describe('触发模式门禁', () => {
  const service = new RuleEngineService(
    {} as never,
    {} as never,
    {
      version: async () => ({ id: 'v1', ruleCode: 'only_schedule', name: '仅周期', dsl: { triggerModes: ['SCHEDULE'] } }),
    } as never,
    {} as never,
    {} as never,
  )

  test('未勾选的模式不能执行', async () => {
    await expect(service.run({ versionId: 'v1', mode: 'MANUAL', from: '', to: '' }))
      .rejects.toThrow('规则未启用触发模式：MANUAL')
  })

  test('BACKFILL 已下架，任何调用都不放行', async () => {
    await expect(service.run({ versionId: 'v1', mode: 'BACKFILL', from: '', to: '' }))
      .rejects.toThrow('暂不支持的触发模式：BACKFILL')
  })

  test('EVENT 是已实现模式，但同样受 DSL 勾选门禁', async () => {
    const dsl = {
      dslVersion: '1.0',
      ruleCode: 'event_rule',
      name: '事件规则',
      scope: { rootFact: 'device' },
      when: {
        type: 'CONDITION',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['EVENT'],
      testSamples: [],
    }
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: async () => ({ rows: [], rowCount: 0 }),
    }
    const eventService = new RuleEngineService(
      db as never,
      {} as never,
      { version: async () => ({ id: 'v-event', ruleCode: 'event_rule', name: '事件规则', dsl }) } as never,
      {} as never,
      {} as never,
    )
    await expect(eventService.run({ versionId: 'v-event', mode: 'EVENT', from: '', to: '', nodeIds: ['3001'] }))
      .resolves.toEqual({ executions: [], alarmsCreated: 0, alarmsRecovered: 0 })
    await expect(service.run({ versionId: 'v1', mode: 'EVENT', from: '', to: '' }))
      .rejects.toThrow('规则未启用触发模式：EVENT')
  })
})

describe('周期复判调度器', () => {
  const versions = [
    { id: 'v-schedule', dsl: { triggerModes: ['SCHEDULE'] } },
    { id: 'v-manual', dsl: { triggerModes: ['MANUAL'] } },
    { id: 'v-legacy', dsl: {} },
  ]

  test('只执行勾选了 SCHEDULE 的已发布版本', async () => {
    const runs: Array<Record<string, unknown>> = []
    const tenantQueries: Array<string | null> = []
    const db = {
      tryLock: async (key: string, block: () => Promise<unknown>) => {
        expect(key).toBe(RULE_SCHEDULER_LOCK_KEY)
        return await block()
      },
    }
    const scheduler = new RuleScheduler(
      db as never,
      {
        scheduledTenants: async () => [null],
        activeVersions: async (tenantId: string | null) => {
          tenantQueries.push(tenantId)
          return versions
        },
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    const result = await scheduler.tick()
    expect(result).toEqual({ scanned: 3, executed: 1, failed: 0, skipped: false })
    expect(tenantQueries).toEqual([null])
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ versionId: 'v-schedule', mode: 'SCHEDULE', tenantId: null })
  })

  test('全局版本在每个设备租户各执行一次，租户版本只在本租户执行', async () => {
    const LARGE = '9223372036854775807'
    const OTHER = '9223372036854775806'
    const runs: Array<Record<string, unknown>> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      {
        scheduledTenants: async () => [LARGE, OTHER],
        activeVersions: async (tenantId: string | null) => {
          const global = { id: 'v-global', tenantId: null, dsl: { triggerModes: ['SCHEDULE'] } }
          if (tenantId === LARGE) {
            return [global, { id: 'v-tenant', tenantId: LARGE, dsl: { triggerModes: ['SCHEDULE'] } }]
          }
          return [global]
        },
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    const result = await scheduler.tick()
    expect(result).toEqual({ scanned: 3, executed: 3, failed: 0, skipped: false })
    expect(runs.map((run) => [run.versionId, run.tenantId])).toEqual([
      ['v-global', LARGE],
      ['v-tenant', LARGE],
      ['v-global', OTHER],
    ])
  })

  test('activeVersions 只返回每条规则的当前发布版本', async () => {
    let sql = ''
    const store = new RuleStore({
      connection: () => ({ dialect: 'postgres', placeholder: 'numbered' }),
      query: async (text: string) => {
        sql = text
        return { rows: [], rowCount: 0 }
      },
    } as never)
    await store.activeVersions()
    expect(sql).toContain('d.published_version=v.version')
    expect(sql).not.toContain('?')
  })

  test('拿不到跨进程锁时本轮跳过', async () => {
    const runs: unknown[] = []
    const scheduler = new RuleScheduler(
      { tryLock: async () => null } as never,
      { scheduledTenants: async () => [null], activeVersions: async () => versions } as never,
      { run: async (input: unknown) => { runs.push(input) } } as never,
    )
    const result = await scheduler.tick()
    expect(result.skipped).toBe(true)
    expect(runs).toHaveLength(0)
  })

  test('单条规则失败不影响同轮其他规则', async () => {
    const errors: string[] = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      { scheduledTenants: async () => [null], activeVersions: async () => [{ id: 'v1', dsl: { triggerModes: ['SCHEDULE'] } }, { id: 'v2', dsl: { triggerModes: ['SCHEDULE'] } }] } as never,
      {
        run: async (input: { versionId: string }) => {
          if (input.versionId === 'v1') throw new Error('规则执行失败')
        },
      } as never,
    )
    scheduler.start(60_000, (_error, versionId) => errors.push(versionId))
    const result = await scheduler.tick()
    scheduler.dispose()
    expect(result.failed).toBe(1)
    expect(result.executed).toBe(1)
    expect(errors).toEqual(['v1'])
  })
})
