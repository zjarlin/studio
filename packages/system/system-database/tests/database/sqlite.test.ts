import { describe, expect, test } from 'bun:test'
import {
  adaptSqlJsDatabase,
  migrateSqlite,
  type SqlJsBindParams,
} from '../../backend/sqlite.ts'
import { persistSqliteFileAtomically } from '../../backend/sqlite-file.ts'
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

  // 参数类型跟随 `SqlJsBindParams`：假实现要能被当成 sql.js 的 `Database`
  // 传进去，所以不能只写 `readonly unknown[]`（只在内部流转的容器才用只读形态）。
  run(statement: string, params?: SqlJsBindParams): unknown {
    // 测试只走位置参数（数组）形态；具名参数由 sql.js 自己展开，假实现不模拟。
    this.runCalls.push({ sql: statement, params: Array.isArray(params) ? [...params] : undefined })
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

/**
 * 历史表行的**列名**快照。
 *
 * 刻意用列名而不是 `HistoryRow` 的驼峰字段：假数据库收到的就是 SQL 结果集，
 * `normaliseHistoryRow()` 正是要把这种形状转成 `HistoryRow`。标成
 * `Partial<HistoryRow>` 会把 `installed_rank` 判成非法键 —— 那是把「输入形状」
 * 与「规范化后的形状」混成了一个类型。
 */
function history(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

/**
 * 造一行「库已应用 V10、当前 bundle 只到 V1」的历史行。
 *
 * 三处断言（out-of-order 开/关、future 不阻止启动）都用它：这三条的分叉点
 * 只在策略参数上，历史形状必须逐字相同，否则比的不是策略。
 */
function currentTableRow(): Record<string, unknown> {
  return history({
    installed_rank: 1,
    version: '10',
    description: 'current table',
    script: 'V10__current_table.sql',
    checksum: checksumFlyway('CREATE TABLE current_table (id INTEGER);'),
  })
}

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
    database.rows = [currentTableRow()]

    const result = await migrateSqlite(database, bundle, { outOfOrder: true })

    expect(result.executed).toEqual(['1'])
  })

  test('out-of-order 关闭时拒绝乱序迁移', async () => {
    const database = new FakeSqlJsDatabase()
    database.rows = [currentTableRow()]

    await expect(migrateSqlite(database, bundle)).rejects.toThrow('乱序')
  })

  /**
   * 「库比制品新」不是错误。
   *
   * Flyway 默认 `ignoreMigrationPatterns = [*:future]`：退版部署与热修分支都会
   * 造出「库里有 V10、制品只到 V1」的库。把 future 判成失败会让**降低版本部署
   * 直接起不来**，而它的待执行迁移其实是合法的。这条用例从宿主
   * `backend-ts/tests/database/sqlite.test.ts` 搬来 —— 那份是引擎的旧副本，
   * 副本删除时这条断言不能跟着消失（它守的是 `outOfOrder` 这个开关的意义）。
   */
  test('历史比 bundle 新时 future 行不阻止启动，但参与乱序判定', async () => {
    const database = new FakeSqlJsDatabase()
    database.rows = [currentTableRow()]

    const result = await migrateSqlite(database, bundle, { outOfOrder: true })

    expect(result.executed).toEqual(['1'])
    expect(result.initialVersion).toBe('10')
    expect(result.targetVersion).toBe('10')
  })
})

describe('persistSqliteFileAtomically', () => {
  test('原子写回接口要求数据库能够导出', async () => {
    const database = { exec: () => [] }

    await expect(persistSqliteFileAtomically(database, '/tmp/unused.sqlite'))
      .rejects.toThrow('未提供 export')
  })
})
