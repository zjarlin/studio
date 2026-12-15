/**
 * 规则引擎租户隔离：真 SQLite 上验证读侧可见集、写侧精确归属与版本/定义一致性。
 *
 * 旧 JVM 的读路径是「当前租户 + NULL 全局行」，写路径却有多处缺口。这里的夹具
 * 直接使用生产迁移里的表形状，让 CAST/绑定的实际行为参与断言，而不是只检查 SQL 文本。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { RuleRepository } from '../backend/service/rule-repository.ts'
import { RuleStore } from '../backend/service/rule-store.ts'
import type { RuleCompileResult } from '../shared/index.ts'
import { fakeSqlClient } from './support/fake-db.ts'

const LARGE_TENANT = '9223372036854775807'
const ADJACENT_TENANT = '9223372036854775806'

type Row = Record<string, unknown>

/** 与 `V20260930_120000__iot_general_rule_engine.sql` 的列子集一致。 */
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
    CREATE TABLE iot_rule_version (
      id INTEGER PRIMARY KEY,
      rule_id INTEGER NOT NULL REFERENCES iot_rule_definition(id),
      version INTEGER NOT NULL,
      rule_code TEXT NOT NULL,
      name TEXT NOT NULL,
      dsl TEXT NOT NULL CHECK(json_valid(dsl)),
      compiled TEXT NOT NULL CHECK(json_valid(compiled)),
      published_by INTEGER,
      published_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      tenant_id INTEGER,
      UNIQUE(rule_id, version)
    );
    CREATE TABLE iot_device (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      device_key TEXT,
      tenant_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE iot_rule_execution (
      id INTEGER PRIMARY KEY,
      rule_version_id INTEGER NOT NULL REFERENCES iot_rule_version(id),
      episode_id INTEGER,
      trigger_mode TEXT NOT NULL,
      matched INTEGER NOT NULL,
      evaluated_at TIMESTAMP NOT NULL,
      duration_millis INTEGER NOT NULL,
      root_object_id TEXT NOT NULL,
      root_object_name TEXT NOT NULL,
      facts TEXT NOT NULL CHECK(json_valid(facts)),
      evidence TEXT NOT NULL CHECK(json_valid(evidence)),
      action_results TEXT NOT NULL CHECK(json_valid(action_results)),
      tenant_id INTEGER
    );
    CREATE TABLE iot_rule_event_consume (
      observed_event_id INTEGER NOT NULL,
      rule_version_id INTEGER NOT NULL,
      tenant_id INTEGER,
      device_node_id INTEGER,
      state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
      claim_token TEXT,
      lease_until INTEGER,
      consumed_at INTEGER,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
      PRIMARY KEY (observed_event_id, rule_version_id)
    );
  `)
  return db
}

function services(db: Database): {
  repository: RuleRepository
  store: RuleStore
} {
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
  // `RuleStore.publish()` 在连接上开事务，`connection().transaction` 与
  // `transaction()` 都指向同一个实现；测试夹具按生产 `Db` 的形状同时暴露。
  const transaction = async <T>(
    work: (session: { sql: typeof client }) => Promise<T>,
  ): Promise<T> => {
    db.exec('BEGIN')
    try {
      const result = await work({ sql: client })
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const grm = {
    dialect: 'sqlite',
    placeholder: 'positional',
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const, transaction }),
    query: execute,
    client: () => client,
    transaction,
  }
  return {
    repository: new RuleRepository(grm as never),
    store: new RuleStore(grm as never),
  }
}

const validation = {
  valid: true,
  issues: [],
  queryPlan: { facts: [], sources: [] },
} as unknown as RuleCompileResult

const dsl = { dslVersion: '1.0', ruleCode: 'tenant_rule', name: '租户规则' }

function insertDefinition(db: Database, input: {
  id: string
  tenantId: string | null
  name?: string
  status?: string
  publishedVersion?: number | null
}): void {
  db.run(
    `INSERT INTO iot_rule_definition(id, rule_code, name, status, draft_version, draft_dsl, validation, `
    + `published_version, tenant_id) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    [
      input.id,
      `rule_${input.id}`,
      input.name ?? `规则 ${input.id}`,
      input.status ?? 'DRAFT',
      JSON.stringify(dsl),
      JSON.stringify(validation),
      input.publishedVersion ?? null,
      input.tenantId,
    ],
  )
}

function insertVersion(db: Database, input: {
  id: string
  ruleId: string
  tenantId: string | null
  version?: number
}): void {
  db.run(
    `INSERT INTO iot_rule_version(id, rule_id, version, rule_code, name, dsl, compiled, tenant_id) `
    + `VALUES (?, ?, ?, 'tenant_rule', '租户规则', ?, '{}', ?)`,
    [input.id, input.ruleId, input.version ?? 1, JSON.stringify(dsl), input.tenantId],
  )
}

describe('规则读侧租户可见集', () => {
  test('非空租户只看到本租户与 NULL 全局行，19 位租户不串相邻号', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: LARGE_TENANT, name: '本租户' })
      insertDefinition(db, { id: '2', tenantId: ADJACENT_TENANT, name: '相邻租户' })
      insertDefinition(db, { id: '3', tenantId: null, name: '全局规则' })
      const { repository } = services(db)

      const page = await repository.page({ pageNo: 1, pageSize: 10, tenantId: LARGE_TENANT })
      expect(page.total).toBe(2)
      expect(page.list.map((item) => item.name)).toEqual(expect.arrayContaining(['本租户', '全局规则']))
      expect(page.list.some((item) => item.name === '相邻租户')).toBe(false)
      expect(page.list.find((item) => item.name === '本租户')?.tenantId).toBe(LARGE_TENANT)

      expect(await repository.get('1', LARGE_TENANT)).not.toBeNull()
      expect(await repository.get('2', LARGE_TENANT)).toBeNull()
      expect(await repository.get('3', LARGE_TENANT)).not.toBeNull()
      expect(await repository.get('1', ADJACENT_TENANT)).toBeNull()
      expect(await repository.get('2', ADJACENT_TENANT)).not.toBeNull()
    } finally {
      db.close()
    }
  })

  test('空租户只看到 NULL 全局行，非十进制租户看不到任何行', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: '7' })
      insertDefinition(db, { id: '2', tenantId: null })
      const { repository } = services(db)

      expect((await repository.page({ pageNo: 1, pageSize: 10, tenantId: null })).list.map((item) => item.id))
        .toEqual(['2'])
      expect((await repository.page({ pageNo: 1, pageSize: 10, tenantId: 'not-a-number' })).total).toBe(0)
      expect(await repository.get('1', null)).toBeNull()
      expect(await repository.get('2', null)).not.toBeNull()
    } finally {
      db.close()
    }
  })
})

describe('规则写侧精确归属', () => {
  test('非空租户不能修改、校验、启停、删除或发布 NULL 全局行', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: null, name: '全局规则', status: 'PUBLISHED', publishedVersion: 1 })
      const { store } = services(db)

      expect(await store.update({
        id: '1', ruleCode: 'global', name: '被篡改', description: null, dsl, validation,
        expectedVersion: 1, updater: null, tenantId: LARGE_TENANT,
      })).toBeNull()
      expect(await store.saveValidation('1', validation, LARGE_TENANT)).toBe(false)
      expect(await store.updateStatus('1', 'DISABLED', LARGE_TENANT)).toBeNull()
      let deleteError: unknown = null
      try {
        await store.softDelete('1', LARGE_TENANT)
      } catch (error) {
        deleteError = error
      }
      expect(isPlatformError(deleteError)).toBe(true)
      expect((deleteError as Error).message).toBe('规则不存在')
      expect(await store.publish({
        id: '1', version: 1, dsl, compiled: {}, ruleCode: 'global', name: '全局规则',
        publishedBy: null, tenantId: LARGE_TENANT,
      })).toBeNull()

      const row = db.query('SELECT name, status, deleted, draft_version FROM iot_rule_definition WHERE id = 1')
        .get() as Row
      expect(row.name).toBe('全局规则')
      expect(row.status).toBe('PUBLISHED')
      expect(Number(row.deleted)).toBe(0)
      expect(Number(row.draft_version)).toBe(1)
      expect(db.query('SELECT count(*) AS n FROM iot_rule_version WHERE rule_id = 1').get()).toEqual({ n: 0 } as Row)
    } finally {
      db.close()
    }
  })

  test('删除不存在或已删除的规则报「规则不存在」，不把 0 行命中当成功', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: LARGE_TENANT, name: '租户规则' })
      const { repository, store } = services(db)

      let missingError: unknown = null
      try {
        await store.softDelete('999', LARGE_TENANT)
      } catch (error) {
        missingError = error
      }
      expect(isPlatformError(missingError)).toBe(true)
      expect((missingError as Error).message).toBe('规则不存在')

      expect(await store.softDelete('1', LARGE_TENANT)).toBe(true)
      expect(await repository.get('1', LARGE_TENANT)).toBeNull()
      expect(db.query('SELECT deleted, status FROM iot_rule_definition WHERE id = 1').get())
        .toEqual({ deleted: 1, status: 'ARCHIVED' } as Row)

      let repeatError: unknown = null
      try {
        await store.softDelete('1', LARGE_TENANT)
      } catch (error) {
        repeatError = error
      }
      expect(isPlatformError(repeatError)).toBe(true)
      expect((repeatError as Error).message).toBe('规则不存在')
    } finally {
      db.close()
    }
  })

  test('删除别的租户的规则报「规则不存在」且不改动对方行', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '2', tenantId: ADJACENT_TENANT, name: '相邻租户' })
      const { store } = services(db)

      let thrown: unknown = null
      try {
        await store.softDelete('2', LARGE_TENANT)
      } catch (error) {
        thrown = error
      }
      expect(isPlatformError(thrown)).toBe(true)
      expect((thrown as Error).message).toBe('规则不存在')
      expect(db.query(
        `SELECT deleted, status, CAST(tenant_id AS TEXT) AS tenant_id FROM iot_rule_definition WHERE id = 2`,
      ).get()).toEqual({ deleted: 0, status: 'DRAFT', tenant_id: ADJACENT_TENANT } as Row)
    } finally {
      db.close()
    }
  })

  test('空租户只能修改 NULL 行，不能修改租户行；非空写路径不误伤其他租户', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: null, name: '全局规则' })
      insertDefinition(db, { id: '2', tenantId: LARGE_TENANT, name: '租户规则' })
      insertDefinition(db, { id: '3', tenantId: ADJACENT_TENANT, name: '相邻租户' })
      const { store } = services(db)

      expect(await store.saveValidation('1', validation, null)).toBe(true)
      expect(await store.saveValidation('2', validation, null)).toBe(false)

      expect(await store.updateStatus('2', 'DISABLED', LARGE_TENANT)).not.toBeNull()
      expect(await store.updateStatus('3', 'DISABLED', LARGE_TENANT)).toBeNull()
      expect(db.query('SELECT status FROM iot_rule_definition WHERE id = 3').get()).toEqual({ status: 'DRAFT' } as Row)
    } finally {
      db.close()
    }
  })
})

describe('规则版本与所属定义一致', () => {
  test('版本、定义、执行记录的租户错位行被隐藏', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: LARGE_TENANT, status: 'PUBLISHED', publishedVersion: 1 })
      insertDefinition(db, { id: '2', tenantId: null, status: 'PUBLISHED', publishedVersion: 1 })
      insertVersion(db, { id: '10', ruleId: '1', tenantId: LARGE_TENANT })
      insertVersion(db, { id: '11', ruleId: '2', tenantId: null })
      // 历史错位：租户版本挂在全局定义上。
      insertVersion(db, { id: '12', ruleId: '2', tenantId: ADJACENT_TENANT, version: 2 })
      const { store } = services(db)

      const active = await store.activeVersions(LARGE_TENANT)
      expect(active.map((item) => item.id).sort()).toEqual(['10', '11'])
      expect(await store.version('12', LARGE_TENANT)).toBeNull()
      expect((await store.versions('2', LARGE_TENANT)).map((item) => item.id).sort()).toEqual(['11'])
      expect((await store.versions('2', null)).map((item) => item.id)).toEqual(['11'])
      expect((await store.activeVersions(null)).map((item) => item.id)).toEqual(['11'])
    } finally {
      db.close()
    }
  })

  test('周期任务只枚举真实存在的租户，不把错位版本带进扫描集合', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: LARGE_TENANT, status: 'PUBLISHED', publishedVersion: 1 })
      insertDefinition(db, { id: '2', tenantId: null, status: 'PUBLISHED', publishedVersion: 1 })
      insertVersion(db, { id: '10', ruleId: '1', tenantId: LARGE_TENANT })
      insertVersion(db, { id: '11', ruleId: '2', tenantId: null })
      // 历史错位：租户版本挂在全局定义上；不能因为它多枚举出一个租户。
      insertVersion(db, { id: '12', ruleId: '2', tenantId: ADJACENT_TENANT, version: 2 })
      const { store } = services(db)

      db.run(`INSERT INTO iot_device(id, name, tenant_id) VALUES (1, '本租户设备', ?), (2, '相邻租户设备', ?)`,
        [LARGE_TENANT, ADJACENT_TENANT])
      expect(await store.scheduledTenants()).toEqual([ADJACENT_TENANT, LARGE_TENANT])
      db.run(`INSERT INTO iot_device(id, name, tenant_id) VALUES (3, '历史全局设备', NULL)`)
      expect(await store.scheduledTenants()).toEqual([null, ADJACENT_TENANT, LARGE_TENANT])
      expect((await store.activeVersions(null)).map((item) => item.id)).toEqual(['11'])
      expect((await store.activeVersions(LARGE_TENANT)).map((item) => item.id).sort()).toEqual(['10', '11'])
      // 相邻租户只看到 NULL 全局版本 11；错位版本 12 不能出现。
      expect((await store.activeVersions(ADJACENT_TENANT)).map((item) => item.id)).toEqual(['11'])
    } finally {
      db.close()
    }
  })

  test('执行记录要求自身、版本、定义三处租户都可见', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: LARGE_TENANT, status: 'PUBLISHED', publishedVersion: 1 })
      insertVersion(db, { id: '10', ruleId: '1', tenantId: LARGE_TENANT })
      const { store } = services(db)
      await store.saveExecution({
        ruleVersionId: '10', episodeId: null, triggerMode: 'MANUAL', matched: true,
        evaluatedAt: new Date(0).toISOString(), durationMillis: 1, rootObjectId: '1001',
        rootObjectName: '1号泵', facts: {}, evidence: [], actionResults: [], tenantId: LARGE_TENANT,
      })
      db.run(
        `INSERT INTO iot_rule_execution(id, rule_version_id, trigger_mode, matched, evaluated_at, `
        + `duration_millis, root_object_id, root_object_name, facts, evidence, action_results, tenant_id) `
        + `VALUES (99, 10, 'MANUAL', 1, 0, 1, '1001', '1号泵', '{}', '[]', '[]', ?)`,
        [ADJACENT_TENANT],
      )

      expect((await store.executions('1', 10, LARGE_TENANT)).map((item) => item.id)).not.toContain('99')
      expect(await store.executions('1', 10, ADJACENT_TENANT)).toEqual([])
      expect(await store.executions('1', 10, null)).toEqual([])
    } finally {
      db.close()
    }
  })

  test('执行记录查询条数按冻结基线限制在 1..500，不静默钳制', async () => {
    const db = memoryDb()
    try {
      insertDefinition(db, { id: '1', tenantId: null, status: 'PUBLISHED', publishedVersion: 1 })
      insertVersion(db, { id: '10', ruleId: '1', tenantId: null })
      const { store } = services(db)
      for (const limit of [0, 501, 1.5, Number.NaN]) {
        let thrown: unknown = null
        try {
          await store.executions('1', limit, null)
        } catch (error) {
          thrown = error
        }
        expect(isPlatformError(thrown)).toBe(true)
        expect((thrown as Error).message).toBe('查询条数须为 1 至 500')
      }
      // 边界值本身合法，返回空列表而不是报错。
      expect(await store.executions('1', 1, null)).toEqual([])
      expect(await store.executions('1', 500, null)).toEqual([])
    } finally {
      db.close()
    }
  })
})
