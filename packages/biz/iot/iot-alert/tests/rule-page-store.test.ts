/**
 * `/iot/general-rule-engine/page` 的分页与排序：真 SQLite 上验证。
 *
 * 冻结 Kotlin `RuleEngineStore.pageDefinitions()` 有三条可观察语义：
 *
 * 1. `require(pageNo in 1..100_000 && pageSize in 1..100)`，越界报
 *    「分页参数无效」。此前 TS 静默钳制，`pageSize=101` 只回 100 行、
 *    `pageSize=0` 被改成 1 行，调用方无从发现参数越界。
 * 2. 排序是 `ORDER BY update_time DESC,id DESC`。只按时间排序时，
 *    同一毫秒写入的规则在 LIMIT/OFFSET 之间可能换位，翻页会重复或漏行。
 * 3. 总数与列表共用同一租户/关键字/状态谓词。
 *
 * 用例直接建出生产迁移的表形状，让占位符与 CAST 的真实行为参与断言。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { isPlatformError, type PlatformErrorKind } from '@zjarlin/platform-http-contract/shared'
import { RuleRepository } from '../backend/service/rule-repository.ts'
import { fakeSqlClient } from './support/fake-db.ts'

type Row = Record<string, unknown>

/** 与 `V20260930_120000__iot_general_rule_engine.sql` 的定义表列子集一致。 */
function memoryDb(): Database {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE iot_rule_definition (
      id INTEGER PRIMARY KEY,
      rule_code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL,
      draft_version INTEGER NOT NULL DEFAULT 1,
      draft_dsl TEXT NOT NULL CHECK(json_valid(draft_dsl)),
      validation TEXT CHECK(validation IS NULL OR json_valid(validation)),
      published_version INTEGER,
      tenant_id INTEGER,
      creator INTEGER,
      updater INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0,
      create_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      update_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
    );
  `)
  return db
}

function repositoryOf(db: Database): RuleRepository {
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const stmt = db.prepare(sql)
    const values = params as never[]
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = stmt.run(...values)
      return { rows: [] as Row[], rowCount: result.changes }
    }
    return { rows: stmt.all(...values) as Row[], rowCount: 0 }
  }
  const client = fakeSqlClient(execute, 'positional')
  const grm = {
    dialect: 'sqlite',
    placeholder: 'positional',
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async (fn: (session: { query: typeof execute; sql: typeof client }) => Promise<unknown>) =>
        await fn({ query: execute, sql: client }),
    }),
    query: execute,
    client: () => client,
  }
  return new RuleRepository(grm as never)
}

function insert(db: Database, input: {
  id: string
  name: string
  updateTime: number
  status?: string
  tenantId?: string | null
}): void {
  db.run(
    `INSERT INTO iot_rule_definition(id, rule_code, name, status, draft_version, draft_dsl, tenant_id, update_time) `
    + `VALUES (?, ?, ?, ?, 1, '{}', ?, ?)`,
    [
      input.id,
      `rule_${input.id}`,
      input.name,
      input.status ?? 'DRAFT',
      input.tenantId === undefined ? null : input.tenantId,
      input.updateTime,
    ],
  )
}

async function expectValidation(pending: Promise<unknown>, message = '分页参数无效'): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

describe('规则列表分页范围', () => {
  test('pageSize=101 与 pageNo=100001 都被拒绝，不再静默钳制', async () => {
    const db = memoryDb()
    try {
      const repository = repositoryOf(db)
      await expectValidation(repository.page({ pageNo: 1, pageSize: 101 }))
      await expectValidation(repository.page({ pageNo: 100001, pageSize: 10 }))
    } finally {
      db.close()
    }
  })

  test('pageSize=0 / pageNo=0 / 非整数页码同样报错', async () => {
    const db = memoryDb()
    try {
      const repository = repositoryOf(db)
      await expectValidation(repository.page({ pageNo: 1, pageSize: 0 }))
      await expectValidation(repository.page({ pageNo: 0, pageSize: 10 }))
      await expectValidation(repository.page({ pageNo: 1.5, pageSize: 10 }))
      await expectValidation(repository.page({ pageNo: 1, pageSize: Number.NaN }))
    } finally {
      db.close()
    }
  })

  test('边界值 pageNo=100000 / pageSize=100 被接受', async () => {
    const db = memoryDb()
    try {
      insert(db, { id: '1', name: '唯一规则', updateTime: 1_000 })
      const page = await repositoryOf(db).page({ pageNo: 100_000, pageSize: 100 })
      expect(page.total).toBe(1)
      expect(page.list).toEqual([])
    } finally {
      db.close()
    }
  })
})

describe('规则列表二级排序', () => {
  test('同一 update_time 按 id 倒序，翻页不重复也不漏行', async () => {
    const db = memoryDb()
    try {
      // 三行时间完全相同：只按 update_time 排序时 SQLite 的结果顺序不保证，
      // 但主键次序必须是 3、2、1；逐页取一页时三段拼起来要等于整表。
      insert(db, { id: '1', name: '规则一', updateTime: 1_000 })
      insert(db, { id: '2', name: '规则二', updateTime: 1_000 })
      insert(db, { id: '3', name: '规则三', updateTime: 1_000 })
      const repository = repositoryOf(db)

      const first = await repository.page({ pageNo: 1, pageSize: 1 })
      const second = await repository.page({ pageNo: 2, pageSize: 1 })
      const third = await repository.page({ pageNo: 3, pageSize: 1 })
      const all = await repository.page({ pageNo: 1, pageSize: 3 })
      expect(first.list.map((item) => item.id)).toEqual(['3'])
      expect(second.list.map((item) => item.id)).toEqual(['2'])
      expect(third.list.map((item) => item.id)).toEqual(['1'])
      expect(all.list.map((item) => item.id)).toEqual(['3', '2', '1'])
      expect(all.total).toBe(3)
    } finally {
      db.close()
    }
  })

  test('时间不同仍以 update_time 优先，同一时刻才用 id 兜底', async () => {
    const db = memoryDb()
    try {
      insert(db, { id: '9', name: '旧规则', updateTime: 1_000 })
      insert(db, { id: '4', name: '新规则', updateTime: 2_000 })
      insert(db, { id: '5', name: '新规则二', updateTime: 2_000 })
      const page = await repositoryOf(db).page({ pageNo: 1, pageSize: 10 })
      expect(page.list.map((item) => item.id)).toEqual(['5', '4', '9'])
    } finally {
      db.close()
    }
  })
})

describe('规则列表的谓词与总数一致性', () => {
  test('status 过滤与关键字同时生效，总数与列表同源', async () => {
    const db = memoryDb()
    try {
      insert(db, { id: '1', name: '高温告警', updateTime: 1_000, status: 'PUBLISHED' })
      insert(db, { id: '2', name: '高温停机', updateTime: 2_000, status: 'DRAFT' })
      insert(db, { id: '3', name: '低温告警', updateTime: 3_000, status: 'PUBLISHED' })
      const repository = repositoryOf(db)

      const filtered = await repository.page({ pageNo: 1, pageSize: 10, keyword: '高温', status: 'PUBLISHED' })
      expect(filtered.total).toBe(1)
      expect(filtered.list.map((item) => item.id)).toEqual(['1'])

      const all = await repository.page({ pageNo: 1, pageSize: 10 })
      expect(all.total).toBe(3)
      expect(all.list.map((item) => item.id)).toEqual(['3', '2', '1'])
    } finally {
      db.close()
    }
  })
})

describe('规则列表的 PostgreSQL 语句形状', () => {
  test('关键字谓词各用一个占位符，19 位租户原文与分页按出现顺序绑定', async () => {
    const seen: { sql: string; params: readonly unknown[] }[] = []
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      if (sql.startsWith('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')) {
        return { rows: [] as Row[], rowCount: 0 }
      }
      seen.push({ sql, params })
      return { rows: [] as Row[], rowCount: 0 }
    }
    const grm = {
      dialect: 'postgres',
      placeholder: 'numbered',
      connection: () => ({
        dialect: 'postgres' as const,
        placeholder: 'numbered' as const,
        transaction: async (fn: (session: { query: typeof execute; sql: ReturnType<typeof fakeSqlClient> }) => Promise<unknown>) =>
          await fn({ query: execute, sql: fakeSqlClient(execute, 'numbered') }),
      }),
      query: execute,
      client: () => fakeSqlClient(execute, 'numbered'),
    }
    const repository = new RuleRepository(grm as never)
    await repository.page({
      pageNo: 2,
      pageSize: 25,
      keyword: '高温',
      status: 'PUBLISHED',
      tenantId: '9223372036854775807',
    })
    const first = seen[0]
    expect(first).toBeDefined()
    // 两个独立编号：SQLite 的 `?` 不能复用，两种方言保持同一形状。
    expect(first?.sql).toContain('rule_code LIKE $3')
    expect(first?.sql).toContain('name LIKE $2')
    expect(first?.sql).toContain('ORDER BY update_time DESC, id DESC')
    // 租户、两个模式、状态、LIMIT、OFFSET 共 6 个值；19 位租户保持字符串原文。
    expect(first?.params).toEqual([
      '9223372036854775807',
      '%高温%',
      '%高温%',
      'PUBLISHED',
      25,
      25,
    ])
  })
})
