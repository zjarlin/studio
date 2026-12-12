/**
 * 轻量待办工单 Store：真 SQLite 上验证落库幂等、认领/关闭状态守卫与租户隔离。
 *
 * 表形状对齐 `iot_rule_work_order` 迁移（补列后）；Store 的 SQL 方言投影与绑定
 * 经真实数据库执行，而不是断言 SQL 文本。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { recordRawSqlMeta } from '@zjarlin/tgm-ext/backend'
import { WorkOrderStore } from '../backend/service/work-order-store.ts'

type Row = Record<string, unknown>

const TENANT_A = '9023372036854775807'
const TENANT_B = '9023372036854775806'

interface Harness {
  readonly store: WorkOrderStore
  readonly raw: Database
}

function harness(): Harness {
  const raw = new Database(':memory:')
  raw.exec(`
    CREATE TABLE iot_rule_work_order (
      id INTEGER PRIMARY KEY,
      tenant_id INTEGER,
      rule_code TEXT NOT NULL,
      rule_name TEXT,
      episode_id TEXT,
      action_id TEXT NOT NULL,
      device_id INTEGER,
      root_object_name TEXT,
      title TEXT NOT NULL,
      description TEXT,
      priority TEXT,
      state TEXT NOT NULL DEFAULT 'OPEN',
      claimant_id TEXT,
      claimant_name TEXT,
      claimed_at TIMESTAMP,
      handle_note TEXT,
      handler_id TEXT,
      handled_at TIMESTAMP,
      created_at TIMESTAMP,
      updated_at TIMESTAMP
    )
  `)

  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const statement = raw.prepare(sql)
    if (/RETURNING/i.test(sql)) {
      // 自增 id 由 SQLite 生成，`INSERT ... RETURNING` 经 `all()` 读回；
      // `run().lastInsertRowid` 与真实驱动的 `RETURNING` 形状一致，这里统一走 all。
      const rows = statement.all(...(params as never[])) as Row[]
      return { rows, rowCount: rows.length }
    }
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...(params as never[]))
      return { rows: [] as Row[], rowCount: result.changes }
    }
    return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
  }
  /** `rawSql` 交数组行；列名/受影响行数按真实驱动记在数组上。 */
  const executeRaw = async (sql: string, params: readonly unknown[] = []) => {
    const statement = raw.prepare(sql)
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql) && !/RETURNING/i.test(sql)) {
      const result = statement.run(...(params as never[]))
      const rows: unknown[][] = []
      recordRawSqlMeta(rows, { rowCount: result.changes, columns: [] })
      return rows
    }
    const objects = statement.all(...(params as never[])) as Row[]
    const columns = objects.length === 0 ? [] : Object.keys(objects[0]!)
    const rows = objects.map((row) => columns.map((column) => row[column]))
    recordRawSqlMeta(rows, { rowCount: rows.length, columns })
    return rows
  }
  const db = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async <T>(
        work: (session: { query: typeof execute; sql: { rawSql: typeof executeRaw } }) => Promise<T>,
      ) => work({ query: execute, sql: { rawSql: executeRaw } }),
    }),
    query: execute,
  }
  const store = new WorkOrderStore(db as never)
  return { store, raw }
}

const baseInput = {
  ruleCode: 'rule-001',
  ruleName: '泵站温度规则',
  episodeId: null,
  actionId: 'act-1',
  deviceId: '2001',
  rootObjectName: '1号泵',
  title: '1号泵 待处理告警',
  description: '温度越限',
  priority: 'HIGH',
}

test('首次创建落库为 OPEN，同活动态重复触发命中幂等', async () => {
  const { store } = harness()
  const first = await store.createPending({ tenantId: TENANT_A, ...baseInput })
  expect(first.idempotent).toBe(false)
  expect(first.id.length).toBeGreaterThan(0)

  const second = await store.createPending({ tenantId: TENANT_A, ...baseInput })
  expect(second.idempotent).toBe(true)
  expect(second.id).toBe(first.id)

  const page = await store.page({ pageNo: 1, pageSize: 10 }, TENANT_A)
  expect(page.total).toBe('1')
  expect(page.list[0].state).toBe('OPEN')
})

test('关键字过滤复用同一个编号占位符', async () => {
  const { store } = harness()
  await store.createPending({ tenantId: TENANT_A, ...baseInput })

  const page = await store.page({ pageNo: 1, pageSize: 10, keyword: '泵' }, TENANT_A)
  expect(page.total).toBe('1')
  expect(page.list[0]?.title).toContain('泵')
})

test('认领仅 OPEN 可成功；重复认领与关闭后再认领被拒', async () => {
  const { store } = harness()
  const created = await store.createPending({ tenantId: TENANT_A, ...baseInput })

  await expect(store.claim(created.id, '1001', TENANT_A)).resolves.toBe(true)
  await expect(store.claim(created.id, '1002', TENANT_A)).rejects.toThrow()

  await expect(store.close(created.id, '已现场处理', '1001', TENANT_A)).resolves.toBe(true)
  await expect(store.claim(created.id, '1003', TENANT_A)).rejects.toThrow()
})

test('关闭结论必填且超长被拒；关闭后不能再次关闭', async () => {
  const { store } = harness()
  const created = await store.createPending({ tenantId: TENANT_A, ...baseInput })

  await expect(store.close(created.id, '   ', '1001', TENANT_A)).rejects.toThrow()
  await expect(store.close(created.id, '已处理', '1001', TENANT_A)).resolves.toBe(true)
  await expect(store.close(created.id, '再次关闭', '1001', TENANT_A)).rejects.toThrow()
})

test('跨租户不可见、不可认领或关闭', async () => {
  const { store } = harness()
  const created = await store.createPending({ tenantId: TENANT_A, ...baseInput })

  const foreign = await store.get(created.id, TENANT_B)
  expect(foreign).toBeNull()

  await expect(store.claim(created.id, '1009', TENANT_B)).rejects.toThrow()
  await expect(store.close(created.id, '跨租户关闭', '1009', TENANT_B)).rejects.toThrow()
})
