import { describe, expect, test } from 'bun:test'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import { RuleEngineController } from '../backend/controller/rule-engine-controller.ts'
import { principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { RuleScheduler, RULE_SCHEDULER_LOCK_KEY } from '../backend/service/rule-scheduler.ts'
import { RuleStore } from '../backend/service/rule-store.ts'
import { fakeSqlClient } from './support/fake-db.ts'
import { callRoute } from './support/route-call.ts'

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
    const execute = async () => ({ rows: [], rowCount: 0 })
    const client = fakeSqlClient(execute, 'numbered')
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: execute,
      client: () => client,
      transaction: async (work: (session: { sql: typeof client }) => Promise<unknown>) => await work({ sql: client }),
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

  test('同一调度轮次按租户触发重复提醒', async () => {
    const repeated: Array<string | null> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      { scheduledTenants: async () => [], activeVersions: async () => [] } as never,
      { run: async () => undefined } as never,
      {
        dispatchDueRepeats: async (tenantId: string | null) => {
          repeated.push(tenantId)
          return { scanned: 0, planned: 0, sent: 0, failed: 0 }
        },
      } as never,
      { repeatTenants: async () => [null, '2002'] } as never,
    )

    expect(await scheduler.tick()).toEqual({ scanned: 0, executed: 0, failed: 0, skipped: false })
    expect(repeated).toEqual([null, '2002'])
  })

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
    const execute = async (text: string) => {
      sql = text
      return { rows: [], rowCount: 0 }
    }
    const client = fakeSqlClient(execute, 'numbered')
    const store = new RuleStore({
      connection: () => ({ dialect: 'postgres', placeholder: 'numbered' }),
      query: execute,
      client: () => client,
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

  test('周期执行按版本窗口回看历史，不再读 latest 当前值', async () => {
    const runs: Array<Record<string, unknown>> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      {
        scheduledTenants: async () => [null],
        activeVersions: async () => [{
          id: 'v-window',
          queryPlan: { queryPlan: { window: { type: 'TUMBLING', duration: 'PT15M' } } },
          dsl: { triggerModes: ['SCHEDULE'] },
        }],
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    await scheduler.tick()
    const run = runs[0] as { readonly from: string; readonly to: string; readonly limit: number }
    expect(run.limit).toBe(10000)
    expect(run.to).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    // 版本里声明 PT15M 时，周期复判必须回看 15 分钟，不能退回缺省 5 分钟。
    expect(Date.parse(run.to) - Date.parse(run.from)).toBe(15 * 60 * 1000)
  })

  test('旧版编译产物没有窗口时回退读取 DSL 的 PT15M', async () => {
    const runs: Array<Record<string, unknown>> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      {
        scheduledTenants: async () => [null],
        activeVersions: async () => [{
          id: 'v-legacy-compiled',
          // 旧发布行的 compiled 只有 dsl/fields/actionIds，不带 queryPlan.window。
          dsl: {
            triggerModes: ['SCHEDULE'],
            when: {
              type: 'AGGREGATE',
              source: 'device',
              window: { type: 'TUMBLING', duration: 'PT15M' },
            },
          },
          queryPlan: {
            dsl: {
              triggerModes: ['SCHEDULE'],
              when: {
                type: 'AGGREGATE',
                source: 'device',
                window: { type: 'TUMBLING', duration: 'PT15M' },
              },
            },
            fields: ['device.status'],
            actionIds: ['alarm'],
          },
        }],
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    await scheduler.tick()
    const run = runs[0] as { readonly from: string; readonly to: string }
    // 冻结 Kotlin `runPublished()` 读发布版本的 queryPlan.window；旧 TS 发布行
    // 没有那一层时，不能把 DSL 明明写着的 PT15M 丢成缺省 5 分钟。
    expect(Date.parse(run.to) - Date.parse(run.from)).toBe(15 * 60 * 1000)
  })

  test('没有聚合窗口的版本回落到 Kotlin 的 5 分钟', async () => {
    const runs: Array<Record<string, unknown>> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      {
        scheduledTenants: async () => [null],
        activeVersions: async () => [{
          id: 'v-legacy',
          queryPlan: { queryPlan: { fields: ['device.status'], window: null } },
          dsl: { triggerModes: ['SCHEDULE'] },
        }],
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    await scheduler.tick()
    const run = runs[0] as { readonly from: string; readonly to: string }
    expect(Date.parse(run.to) - Date.parse(run.from)).toBe(5 * 60 * 1000)
  })

  test('非法窗口时长不把回看长度算成零或 NaN', async () => {
    const runs: Array<Record<string, unknown>> = []
    const scheduler = new RuleScheduler(
      { tryLock: async (_key: string, block: () => Promise<unknown>) => await block() } as never,
      {
        scheduledTenants: async () => [null],
        activeVersions: async () => [{
          id: 'v-bad-window',
          queryPlan: { queryPlan: { window: { type: 'TUMBLING', duration: 'not-a-duration' } } },
          dsl: { triggerModes: ['SCHEDULE'] },
        }],
      } as never,
      { run: async (input: Record<string, unknown>) => { runs.push(input) } } as never,
    )
    await scheduler.tick()
    const run = runs[0] as { readonly from: string; readonly to: string }
    expect(Date.parse(run.to) - Date.parse(run.from)).toBe(5 * 60 * 1000)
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

describe('规则控制器默认扫描上限', () => {
  function controllerWithCapture(): {
    readonly controller: RuleEngineController
    readonly runs: Array<Record<string, unknown>>
  } {
    const runs: Array<Record<string, unknown>> = []
    const service = {
      run: async (input: Record<string, unknown>) => {
        runs.push(input)
        return { executions: [], alarmsCreated: 0, alarmsRecovered: 0 }
      },
    }
    return { controller: new RuleEngineController(service as never), runs }
  }

  function context(): HttpContext {
    return { principal: principal({ userId: 1, tenantId: '1' }), visitTenantId: '1' }
  }

  async function invokeRun(
    controller: RuleEngineController,
    path: string,
    body?: string,
  ): Promise<void> {
    const withoutPrefix = path.startsWith('/admin-api') ? path.slice('/admin-api'.length) : path
    const queryIndex = withoutPrefix.indexOf('?')
    const routePath = queryIndex === -1 ? withoutPrefix : withoutPrefix.slice(0, queryIndex)
    const search = queryIndex === -1 ? '' : withoutPrefix.slice(queryIndex)
    await callRoute(controller.routeApp, routePath, {
      method: 'POST',
      ...(search.startsWith('?') ? { query: search.slice(1) } : {}),
      context: context(),
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body }),
    })
  }

  test('未传 limit 时控制器不把它改写成 50', async () => {
    const { controller, runs } = controllerWithCapture()
    await invokeRun(controller, '/admin-api/iot/general-rule-engine/run?versionId=1')
    expect(runs[0]).not.toHaveProperty('limit')
  })

  test('显式 limit 仍然原样传给服务', async () => {
    const { controller, runs } = controllerWithCapture()
    await invokeRun(controller, '/admin-api/iot/general-rule-engine/run?versionId=1&limit=25')
    expect(runs[0]).toMatchObject({ limit: 25 })
  })

  test('请求体里的 limit 在查询参数缺省时仍生效', async () => {
    const { controller, runs } = controllerWithCapture()
    await invokeRun(controller, '/admin-api/iot/general-rule-engine/run?versionId=1', JSON.stringify({ limit: 30 }))
    expect(runs[0]).toMatchObject({ limit: 30 })
  })
})
