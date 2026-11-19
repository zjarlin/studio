import { describe, expect, test } from 'bun:test'
import {
  adaptSqlJsDatabase,
  migrateSqlite,
  persistSqliteFileAtomically,
} from '../../backend/sqlite.ts'
import { checksumFlyway } from '../../backend/flyway.ts'
import type { HistoryRow, MigrationBundle } from '../../backend/types.ts'

const sql = 'CREATE TABLE sample (id INTEGER PRIMARY KEY);'
const bundle: MigrationBundle = {
  database: 'sqlite',
  migrations: [{
    kind: 'versioned',
    version: '1',
    description: 'create sample',
    script: 'V1__create_sample.sql',
    sql,
    checksum: checksumFlyway(sql),
  }],
}

class FakeSqlJsDatabase {
  readonly execCalls: string[] = []
  readonly runCalls: Array<{ sql: string; params?: readonly unknown[] }> = []
  rows: Record<string, unknown>[] = []
  failingSql: string | null = null

  exec(statement: string): unknown {
    this.execCalls.push(statement)
    if (statement === this.failingSql) throw new Error('迁移 SQL 失败')
    return []
  }

  run(statement: string, params?: readonly unknown[]): unknown {
    this.runCalls.push({ sql: statement, params })
    return { changes: 1 }
  }

  async query<T>(statement: string, params?: readonly unknown[]): Promise<readonly T[]> {
    if (!statement.includes('installed_rank')) return []
    const minimumRank = Number(params?.[0] ?? 0)
    return this.rows
      .filter((row) => Number(row.installed_rank) > minimumRank)
      .sort((left, right) => Number(left.installed_rank) - Number(right.installed_rank)) as T[]
  }

  export(): Uint8Array {
    return new Uint8Array([1, 2, 3])
  }
}

function history(overrides: Partial<HistoryRow> = {}): Record<string, unknown> {
  return {
    installed_rank: 1,
    version: '1',
    description: 'create sample',
    type: 'SQL',
    script: 'V1__create_sample.sql',
    checksum: checksumFlyway(sql),
    installed_by: 'test',
    installed_on: '2026-11-18 00:00:00.000',
    execution_time: 1,
    success: 1,
    ...overrides,
  }
}

describe('adaptSqlJsDatabase', () => {
  test('把 sql.js exec 结果解释为对象行', async () => {
    const database = {
      exec: () => [{ columns: ['VERSION', 'success'], values: [['1', 1]] }],
    }
    const adapted = adaptSqlJsDatabase(database)

    expect(await adapted.query('SELECT version, success FROM history')).toEqual([
      { VERSION: '1', success: 1 },
    ])
  })

  test('参数化 SELECT 转义字符串并替换问号', async () => {
    const database = {
      exec: (statement: string) => {
        expect(statement).toContain("'O''Brien'")
        return [{ columns: ['name'], values: [["O'Brien"]] }]
      },
    }
    const adapted = adaptSqlJsDatabase(database)

    expect(await adapted.query('SELECT ? AS name', ["O'Brien"])).toEqual([{ name: "O'Brien" }])
  })
})

describe('migrateSqlite', () => {
  test('空历史执行完整版本迁移并写入 rank 1', async () => {
    const database = new FakeSqlJsDatabase()

    const result = await migrateSqlite(database, bundle)

    expect(database.execCalls).toEqual(expect.arrayContaining([
      expect.stringContaining('CREATE TABLE IF NOT EXISTS "flyway_schema_history"'),
      'BEGIN IMMEDIATE',
      sql,
      'COMMIT',
    ]))
    const insert = database.runCalls[0]
    expect(insert?.sql).toContain('installed_rank, version, description')
    expect(insert?.params?.[0]).toBe(1)
    expect(insert?.params?.[5]).toBe(bundle.migrations[0]?.checksum)
    expect(result).toEqual({
      initialVersion: null,
      targetVersion: '1',
      migrationsExecuted: 1,
      executed: ['1'],
    })
  })

  test('已应用的相同 checksum 不重复执行', async () => {
    const database = new FakeSqlJsDatabase()
    database.rows = [history()]

    const result = await migrateSqlite(database, bundle)

    expect(database.execCalls).not.toContain('BEGIN IMMEDIATE')
    expect(database.runCalls).toHaveLength(0)
    expect(result.migrationsExecuted).toBe(0)
    expect(result.initialVersion).toBe('1')
    expect(result.targetVersion).toBe('1')
  })

  test('迁移 SQL 失败时回滚且不写历史', async () => {
    const database = new FakeSqlJsDatabase()
    database.failingSql = sql

    await expect(migrateSqlite(database, bundle)).rejects.toThrow('迁移 SQL 失败')

    expect(database.execCalls).toContain('ROLLBACK')
    expect(database.runCalls).toHaveLength(0)
  })

  test('out-of-order 打开时执行低于已应用最高版本的迁移', async () => {
    const database = new FakeSqlJsDatabase()
    const currentSql = 'CREATE TABLE current_table (id INTEGER);'
    database.rows = [history({
      installed_rank: 1,
      version: '10',
      description: 'current table',
      script: 'V10__current_table.sql',
      checksum: checksumFlyway(currentSql),
    })]

    const result = await migrateSqlite(database, bundle, { outOfOrder: true })

    expect(result.executed).toEqual(['1'])
  })

  test('out-of-order 关闭时拒绝乱序迁移', async () => {
    const database = new FakeSqlJsDatabase()
    const currentSql = 'CREATE TABLE current_table (id INTEGER);'
    database.rows = [history({
      installed_rank: 1,
      version: '10',
      description: 'current table',
      script: 'V10__current_table.sql',
      checksum: checksumFlyway(currentSql),
    })]

    await expect(migrateSqlite(database, bundle)).rejects.toThrow('乱序')
  })
})

describe('persistSqliteFileAtomically', () => {
  test('原子写回接口要求数据库能够导出', async () => {
    const database = { exec: () => [] }

    await expect(persistSqliteFileAtomically(database, '/tmp/unused.sqlite'))
      .rejects.toThrow('未提供 export')
  })
})
