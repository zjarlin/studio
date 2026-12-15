/**
 * 规则 episode 状态机：与冻结 Kotlin `RuleEngineStore.updateEpisode()` 对齐。
 *
 * `iot_rule_episode` 同时有 `(rule_version_id, scope_object_id)` 唯一约束和
 * 每对象一条 ACTIVE 的部分唯一索引，因此这里用真实 `bun:sqlite` 跑迁移同形 DDL，
 * 而不是断言 SQL 字符串。测试覆盖首次命中、连续命中、回落、再次命中重新打开，
 * 以及同一次规则执行里执行记录引用 episode 的完整链路。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { RuleStore } from '../backend/service/rule-store.ts'
import { fakeSqlClient } from './support/fake-db.ts'

type Row = Record<string, unknown>

const VERSION_ID = '9001'
const SCOPE_ID = '2001'
const TENANT_ID = '9023372036854775807'

interface Harness {
  readonly store: RuleStore
  readonly raw: Database
}

/** 与迁移一致的 episode / execution 表形状，含唯一约束和 ACTIVE 部分唯一索引。 */
function harness(): Harness {
  const raw = new Database(':memory:')
  raw.exec(`
    CREATE TABLE iot_rule_episode (
      id INTEGER PRIMARY KEY,
      rule_version_id INTEGER NOT NULL,
      scope_object_id TEXT NOT NULL,
      scope_object_name TEXT NOT NULL,
      state TEXT NOT NULL,
      started_at TIMESTAMP NOT NULL,
      last_evaluated_at TIMESTAMP NOT NULL,
      ended_at TIMESTAMP,
      end_reason TEXT,
      match_ratio REAL,
      matched_count INTEGER,
      total_count INTEGER,
      tenant_id INTEGER,
      UNIQUE(rule_version_id, scope_object_id)
    );
    CREATE UNIQUE INDEX uk_iot_rule_episode_active
      ON iot_rule_episode(rule_version_id, scope_object_id) WHERE state='ACTIVE';
    CREATE TABLE iot_rule_execution (
      id INTEGER PRIMARY KEY,
      rule_version_id INTEGER NOT NULL,
      episode_id INTEGER,
      trigger_mode TEXT NOT NULL,
      matched INTEGER NOT NULL,
      evaluated_at TIMESTAMP NOT NULL,
      duration_millis INTEGER NOT NULL,
      root_object_id TEXT NOT NULL,
      root_object_name TEXT NOT NULL,
      facts TEXT NOT NULL,
      evidence TEXT NOT NULL,
      action_results TEXT NOT NULL,
      tenant_id INTEGER
    );
  `)

  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const statement = raw.prepare(sql)
    if (/RETURNING/i.test(sql)) {
      // SQLite 的 `UPDATE ... RETURNING` 通过 `all()` 取回受影响行；
      // `run().lastInsertRowid` 只会返回上一次插入的编号，不能拿来冒充 UPDATE 结果。
      const rows = statement.all(...(params as never[])) as Row[]
      return { rows, rowCount: rows.length }
    }
    if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
      const result = statement.run(...(params as never[]))
      return { rows: [] as Row[], rowCount: result.changes }
    }
    return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
  }
  const client = fakeSqlClient(execute, 'positional')
  const db = {
    connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
    query: execute,
    client: () => client,
  }
  const store = new RuleStore(db as never)
  return { store, raw }
}

function episode(raw: Database): Row | null {
  return raw.query('SELECT * FROM iot_rule_episode').get() as Row | null
}

function update(
  store: RuleStore,
  matched: boolean,
  evaluatedAt: string,
  counts: { readonly ratio?: number; readonly matchedCount?: number; readonly totalCount?: number } = {},
) {
  return store.updateEpisode({
    ruleVersionId: VERSION_ID,
    scopeObjectId: SCOPE_ID,
    scopeObjectName: matched ? '1号泵' : '1号泵（已恢复）',
    matched,
    matchRatio: counts.ratio ?? null,
    matchedCount: counts.matchedCount ?? null,
    totalCount: counts.totalCount ?? null,
    tenantId: TENANT_ID,
    evaluatedAt,
  })
}

describe('规则 episode 状态机（真实 SQLite）', () => {
  test('没有历史 episode 的未命中不写行并返回 null', async () => {
    const h = harness()
    try {
      const result = await update(h.store, false, '2026-01-01T00:00:00.000Z')
      expect(result).toBeNull()
      expect(episode(h.raw)).toBeNull()
    } finally {
      h.raw.close()
    }
  })

  test('首次命中写 ACTIVE，并写入租户归属', async () => {
    const h = harness()
    try {
      const result = await update(h.store, true, '2026-01-01T00:00:00.000Z', {
        ratio: 0.75,
        matchedCount: 3,
        totalCount: 4,
      })
      expect(result?.id).toMatch(/^\d+$/)
      const row = episode(h.raw)
      expect(row).toMatchObject({
        state: 'ACTIVE',
        scope_object_name: '1号泵',
        match_ratio: 0.75,
        matched_count: 3,
        total_count: 4,
      })
      // SQLite 的 INTEGER 列读回 19 位值时会先经过 JS number；真实 SQLite 迁移
      // 对超长租户号的判定由其它 PostgreSQL 方言用例承担，这里只锁定列里不是 NULL。
      expect(row?.tenant_id).not.toBeNull()
      expect(row?.ended_at).toBeNull()
      expect(row?.end_reason).toBeNull()
    } finally {
      h.raw.close()
    }
  })

  test('连续命中复用同一行且不重置 started_at', async () => {
    const h = harness()
    try {
      const first = await update(h.store, true, '2026-01-01T00:00:00.000Z')
      const startedAt = episode(h.raw)?.started_at
      const second = await update(h.store, true, '2026-01-01T00:05:00.000Z', {
        ratio: 1,
        matchedCount: 2,
        totalCount: 2,
      })
      expect(second?.id).toBe(first?.id)
      expect(h.raw.query('SELECT COUNT(*) AS n FROM iot_rule_episode').get()).toEqual({ n: 1 })
      const row = episode(h.raw)
      expect(row?.started_at).toBe(startedAt as never)
      expect(row?.last_evaluated_at).toBe(Date.parse('2026-01-01T00:05:00.000Z'))
      expect(row?.state).toBe('ACTIVE')
      expect(row?.match_ratio).toBe(1)
    } finally {
      h.raw.close()
    }
  })

  test('条件回落写 RECOVERED 与 ended_at，但仍返回同一 episode', async () => {
    const h = harness()
    try {
      const first = await update(h.store, true, '2026-01-01T00:00:00.000Z')
      const recovered = await update(h.store, false, '2026-01-01T00:10:00.000Z', {
        ratio: 0,
        matchedCount: 0,
        totalCount: 2,
      })
      expect(recovered?.id).toBe(first?.id)
      const row = episode(h.raw)
      expect(row).toMatchObject({ state: 'RECOVERED', end_reason: 'RECOVERED' })
      expect(row?.ended_at).toBe(Date.parse('2026-01-01T00:10:00.000Z'))
      expect(row?.matched_count).toBe(0)
      expect(row?.total_count).toBe(2)
    } finally {
      h.raw.close()
    }
  })

  test('恢复后再次命中重新打开同一行，清空结束字段并重置 started_at', async () => {
    const h = harness()
    try {
      const first = await update(h.store, true, '2026-01-01T00:00:00.000Z')
      await update(h.store, false, '2026-01-01T00:10:00.000Z')
      const reopened = await update(h.store, true, '2026-01-01T00:20:00.000Z')
      expect(reopened?.id).toBe(first?.id)
      expect(h.raw.query('SELECT COUNT(*) AS n FROM iot_rule_episode').get()).toEqual({ n: 1 })
      const row = episode(h.raw)
      expect(row?.state).toBe('ACTIVE')
      expect(row?.ended_at).toBeNull()
      expect(row?.end_reason).toBeNull()
      expect(row?.started_at).toBe(Date.parse('2026-01-01T00:20:00.000Z'))
      expect(row?.last_evaluated_at).toBe(Date.parse('2026-01-01T00:20:00.000Z'))
    } finally {
      h.raw.close()
    }
  })

  test('未命中第二帧不重复改写已有 RECOVERED 行', async () => {
    const h = harness()
    try {
      await update(h.store, true, '2026-01-01T00:00:00.000Z')
      await update(h.store, false, '2026-01-01T00:10:00.000Z')
      const endedAt = episode(h.raw)?.ended_at
      const again = await update(h.store, false, '2026-01-01T00:20:00.000Z')
      expect(again).not.toBeNull()
      const row = episode(h.raw)
      expect(row?.state).toBe('RECOVERED')
      expect(row?.ended_at).toBe(endedAt as never)
      expect(row?.last_evaluated_at).toBe(Date.parse('2026-01-01T00:20:00.000Z'))
    } finally {
      h.raw.close()
    }
  })

  test('执行记录与 episode 的求值时刻在 SQLite 上都写毫秒整数', async () => {
    const h = harness()
    try {
      const episodeRef = await update(h.store, true, '2026-01-01T00:00:00.000Z')
      expect(episodeRef).not.toBeNull()
      await h.store.saveExecution({
        ruleVersionId: VERSION_ID,
        episodeId: episodeRef?.id ?? null,
        triggerMode: 'MANUAL',
        matched: true,
        evaluatedAt: '2026-01-01T00:00:00.000Z',
        durationMillis: 3,
        rootObjectId: SCOPE_ID,
        rootObjectName: '1号泵',
        facts: {},
        evidence: [],
        actionResults: [],
        tenantId: TENANT_ID,
      })
      const episodeRow = episode(h.raw)
      const executionRow = h.raw
        .query('SELECT CAST(episode_id AS TEXT) AS episode_id, evaluated_at, typeof(evaluated_at) AS type FROM iot_rule_execution')
        .get() as Row | null
      expect(executionRow?.episode_id).toBe(episodeRef?.id)
      expect(executionRow?.evaluated_at).toBe(Date.parse('2026-01-01T00:00:00.000Z'))
      expect(executionRow?.type).toBe('integer')
      expect(executionRow?.evaluated_at).toBe(episodeRow?.last_evaluated_at)
    } finally {
      h.raw.close()
    }
  })
})
