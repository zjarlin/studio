import { describe, expect, test } from 'bun:test'
import { bindSqlPlaceholders } from '@zjarlin/tgm-ext/backend'
import { RuleStore } from '../backend/service/rule-store.ts'

function postgresStore() {
  const calls: Array<{ readonly sql: string; readonly params: readonly unknown[] }> = []
  const rawSql = async (sql: string, params: readonly unknown[] = []) => {
    // 与生产 rawSql 边界同一条校验：SQL 里最大的编号不能超过参数数组长度。
    bindSqlPlaceholders(sql, params, 'numbered')
    calls.push({ sql, params })
    return []
  }
  const db = {
    connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
    client: () => ({ rawSql }),
    query: rawSql,
    transaction: async (fn: (session: unknown) => unknown) => await fn({ sql: { rawSql } }),
  }
  return { calls, store: new RuleStore(db as never) }
}

describe('规则 SQL 在 PostgreSQL 上的占位符', () => {
  test('版本回读里的租户谓词不会把重复的 `?` 数成额外参数', async () => {
    const { calls, store } = postgresStore()
    await store.version('919181994229776', '2002')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.sql).toContain('CAST(v.id AS TEXT) AS id')
    expect(calls[0]!.params).toContain('919181994229776')
    expect(calls[0]!.params).toContain('2002')
  })
})
