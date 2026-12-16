/**
 * 规则 DSL 里以 JSON 数字书写的 19 位阈值必须原样往返。
 *
 * 请求体接收层已经用旁表记住 19 位整数的原文，但写库若直接 `JSON.stringify`
 * 会把值先舍成双精度数，读库再用普通 `JSON.parse` 也无法恢复。这里用真实
 * SQLite 形状同时覆盖写、读、更新与列表查询，避免只有其中一条路径保真。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { receiveJsonBody } from '@zjarlin/platform-http/backend'
import { jsonTokenText } from '@zjarlin/platform-wire/backend'
import { RuleRepository } from '../backend/service/rule-repository.ts'
import { RuleStore } from '../backend/service/rule-store.ts'
import { fakeSqlClient } from './support/fake-db.ts'

type Row = Record<string, unknown>

/** 建出生产迁移里规则定义表的列子集，JSON 列保留 `json_valid` 约束。 */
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

function executorOf(db: Database) {
  return async (sql: string, params: readonly unknown[] = []) => {
    const statement = db.prepare(sql)
    const values = params as never[]
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...values)
      return { rows: [] as Row[], rowCount: result.changes }
    }
    return { rows: statement.all(...values) as Row[], rowCount: 0 }
  }
}

function grmOf(db: Database) {
  const execute = executorOf(db)
  const client = fakeSqlClient(execute, 'positional')
  const transaction = async (run: (session: { query: typeof execute; sql: typeof client }) => Promise<unknown>) =>
    await run({ query: execute, sql: client })
  return {
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const, transaction }),
    query: execute,
    client: () => client,
    transaction,
  }
}

/** 构造原始请求体；阈值故意不先解析成 JS number，确保 19 位原文进入接收层。 */
function rawBodyWithThreshold(threshold: string): string {
  return `{"dsl":{"dslVersion":"1.0","ruleCode":"precision_rule","name":"精度规则",`
    + `"scope":{"rootFact":"device"},"when":{"type":"CONDITION","source":"device",`
    + `"predicate":{"type":"CONDITION","left":"device.temperature","operator":"GT",`
    + `"right":${threshold}}},"then":[],"triggerModes":["SCHEDULE"],"testSamples":[]}}`
}

function dslOf(rawBody: string): Record<string, unknown> {
  const body = receiveJsonBody(rawBody, 'application/json')
  return body.dsl as Record<string, unknown>
}

function thresholdOf(dsl: unknown): unknown {
  return (dsl as {
    readonly when: { readonly predicate: { readonly right: unknown } }
  }).when.predicate.right
}

describe('规则 DSL 的 19 位阈值保真', () => {
  test('创建与更新都不把 JSON 数字阈值舍入，详情和列表读出仍保留原文', async () => {
    const db = memoryDb()
    try {
      const store = new RuleStore(grmOf(db) as never)
      const repository = new RuleRepository(grmOf(db) as never)

      const created = await store.create({
        ruleCode: 'precision_rule',
        name: '精度规则',
        description: null,
        dsl: dslOf(rawBodyWithThreshold('9007199254740993')),
        validation: { valid: true, issues: [], queryPlan: null },
        tenantId: null,
        creator: null,
      })
      expect(created).not.toBeNull()
      const createdId = String(created?.id ?? '')

      // 数据库原文必须先正确，否则后续读侧再保真也救不回来。
      const stored = db.query<{ readonly draft_dsl: string }, [string]>(
        'SELECT draft_dsl FROM iot_rule_definition WHERE id = ?',
      ).get(createdId)
      expect(stored?.draft_dsl).toContain('"right":9007199254740993')

      expect(jsonTokenText(thresholdOf(created?.dsl))).toBe('9007199254740993')
      expect(JSON.stringify(created?.dsl)).toContain('"right":9007199254740993')

      const detailed = await repository.get(createdId, null)
      expect(jsonTokenText(thresholdOf(detailed?.dsl))).toBe('9007199254740993')

      const page = await repository.page({ pageNo: 1, pageSize: 10 })
      expect(jsonTokenText(thresholdOf(page.list[0]?.dsl))).toBe('9007199254740993')

      const updated = await store.update({
        id: createdId,
        ruleCode: 'precision_rule',
        name: '精度规则',
        description: null,
        dsl: dslOf(rawBodyWithThreshold('9007199254740995')),
        validation: { valid: true, issues: [], queryPlan: null },
        expectedVersion: 1,
        updater: null,
        tenantId: null,
      })
      expect(jsonTokenText(thresholdOf(updated?.dsl))).toBe('9007199254740995')
      expect(JSON.stringify(updated?.dsl)).toContain('"right":9007199254740995')
    } finally {
      db.close()
    }
  })
})
