import { describe, expect, test } from 'bun:test'
import { FlywayError } from '../../backend/errors.ts'
import { checksumFlyway, parseMigrationFilename } from '../../backend/flyway.ts'
import {
  migratePostgres,
  type PostgresMigrationConnection,
  type PostgresMigrationPool,
  type PostgresTransactionalConnection,
} from '../../backend/postgres.ts'
import type {
  HistoryRow,
  MigrationBundle,
  MigrationDefinition,
} from '../../backend/types.ts'

interface RecordedQuery {
  readonly sql: string
  readonly values: readonly unknown[]
}

interface MockConnectionOptions {
  readonly history?: readonly HistoryRow[]
  readonly failingSql?: string
}

interface MockConnection {
  readonly connection: PostgresMigrationConnection & PostgresTransactionalConnection
  readonly queries: RecordedQuery[]
}

function migration(filename: string, sql: string): MigrationDefinition {
  const parsed = parseMigrationFilename(filename)
  return {
    ...parsed,
    sql,
    checksum: checksumFlyway(sql),
  }
}

function historyRow(
  installedRank: number,
  version: string | null,
  checksum: number | null,
  success = true,
): HistoryRow {
  return {
    installedRank,
    version,
    description: version === null ? 'refresh view' : 'existing migration',
    type: 'SQL',
    script: version === null ? 'R__refresh_view.sql' : `V${version}__existing_migration.sql`,
    checksum,
    installedBy: 'flyway',
    installedOn: '2026-11-18T00:00:00.000Z',
    executionTime: 12,
    success,
  }
}

function mockConnection(options: MockConnectionOptions = {}): MockConnection {
  const queries: RecordedQuery[] = []
  const history = options.history ?? []
  const connection = {
    async query<T>(
      sql: string,
      values: readonly unknown[] = [],
    ): Promise<{ rows: T[] }> {
      queries.push({ sql, values })
      if (sql === options.failingSql) {
        throw new Error('迁移脚本故意失败')
      }
      if (/^SELECT \* FROM /.test(sql)) {
        return { rows: history as T[] }
      }
      return { rows: [] as T[] }
    },
  }
  return { connection, queries }
}

function bundle(...migrations: MigrationDefinition[]): MigrationBundle {
  return {
    database: 'postgres',
    migrations,
  }
}

function queryValues(queries: readonly RecordedQuery[], prefix: string): readonly unknown[][] {
  return queries
    .filter((query) => query.sql.startsWith(prefix))
    .map((query) => [...query.values])
}

describe('migratePostgres', () => {
  test('使用限定 schema 建表并一次性执行完整迁移 SQL', async () => {
    const sql = 'CREATE TABLE sample (id integer);\nINSERT INTO sample VALUES (1);'
    const item = migration('V1.2__create_sample.sql', sql)
    const { connection, queries } = mockConnection()

    const result = await migratePostgres(
      connection,
      bundle(item),
      { schema: 'tenant"blue', table: 'custom history' },
    )

    expect(result).toEqual({
      initialVersion: null,
      targetVersion: '1.2',
      migrationsExecuted: 1,
      executed: ['1.2'],
    })
    expect(queries[0]?.sql).toContain('CREATE SCHEMA IF NOT EXISTS "tenant""blue"')
    expect(queries[2]?.sql).toContain('CREATE TABLE IF NOT EXISTS "tenant""blue"."custom history"')
    // 索引名不带 schema 限定 —— PostgreSQL 的 `CREATE INDEX "schema"."name"` 是
    // 语法错误（42601），索引随 `ON "schema"."table"` 落在同一 schema。
    expect(queries[2]?.sql).toContain('CREATE INDEX IF NOT EXISTS "custom history_s_idx" ON "tenant""blue"."custom history"')
    expect(queries.find((query) => query.sql.startsWith('SET LOCAL search_path'))?.sql).toBe('SET LOCAL search_path TO "tenant""blue", pg_catalog')
    expect(queries.filter((query) => query.sql === sql)).toHaveLength(1)
    expect(queryValues(queries, 'INSERT INTO ')[0]?.[0]).toBe(1)
    expect(queryValues(queries, 'INSERT INTO ')[0]?.[6]).toBe('system-database')
  })

  test('迁移脚本失败时不写历史并回滚原始事务', async () => {
    const failingSql = 'ALTER TABLE missing_table ADD COLUMN value integer;'
    const item = migration('V3__broken_change.sql', failingSql)
    const { connection, queries } = mockConnection({ failingSql })

    await expect(migratePostgres(connection, bundle(item))).rejects.toMatchObject({
      name: 'FlywayError',
      code: 'execution',
    })

    expect(queries.some((query) => query.sql.startsWith('INSERT INTO '))).toBe(false)
    expect(queries.at(-1)?.sql).toBe('ROLLBACK')
  })

  test('checksum 不一致时在迁移事务前失败', async () => {
    const item = migration('V2__change_settings.sql', 'UPDATE settings SET enabled = true;')
    const { connection, queries } = mockConnection({
      history: [
        historyRow(1, '2', item.checksum + 1),
      ],
    })

    await expect(migratePostgres(connection, bundle(item))).rejects.toMatchObject({
      code: 'checksum',
    })
    expect(queries.some((query) => query.sql === item.sql)).toBe(false)
  })

  test('outOfOrder=false 拒绝回填旧版本，outOfOrder=true 按版本顺序执行', async () => {
    const version1 = migration('V1__first.sql', 'SELECT 1;')
    const version2 = migration('V2__second.sql', 'SELECT 2;')
    const version3 = migration('V3__third.sql', 'SELECT 3;')
    const history = [historyRow(1, '2', version2.checksum)]

    const blocked = mockConnection({ history })
    await expect(migratePostgres(blocked.connection, bundle(version1, version2))).rejects.toMatchObject({
      code: 'validation',
    })

    const allowed = mockConnection({ history })
    const result = await migratePostgres(
      allowed.connection,
      bundle(version3, version1, version2),
      { outOfOrder: true },
    )

    expect(result.executed).toEqual(['1', '3'])
    const insertedValues = queryValues(allowed.queries, 'INSERT INTO ')
    expect(insertedValues.map((values) => values.slice(0, 2))).toEqual([
      [2, '1'],
      [3, '3'],
    ])
  })

  test('ignoreMissing=true 允许 bundle 删除已应用版本后继续迁移', async () => {
    const version1 = migration('V1__first.sql', 'SELECT 1;')
    const version2 = migration('V2__second.sql', 'SELECT 2;')
    const goneChecksum = checksumFlyway('SELECT 0;')
    const { connection, queries } = mockConnection({
      history: [historyRow(1, '0', goneChecksum)],
    })

    const result = await migratePostgres(
      connection,
      bundle(version1, version2),
      { ignoreMissing: true },
    )

    expect(result).toEqual({
      initialVersion: '0',
      targetVersion: '2',
      migrationsExecuted: 2,
      executed: ['1', '2'],
    })
    expect(queryValues(queries, 'INSERT INTO ').map((values) => values[0])).toEqual([2, 3])
  })

  test('Pool 只租用一条连接并在成功后归还', async () => {
    const { connection } = mockConnection()
    let connects = 0
    let releases = 0
    let poolQueries = 0
    const leasedConnection: PostgresTransactionalConnection = {
      ...connection,
      release: () => {
        releases += 1
      },
    }
    const pool: PostgresMigrationPool = {
      totalCount: 1,
      async query<T>(): Promise<{ rows: T[] }> {
        poolQueries += 1
        return { rows: [] as T[] }
      },
      async connect() {
        connects += 1
        return leasedConnection
      },
    }

    await migratePostgres(pool, bundle())

    expect(connects).toBe(1)
    expect(releases).toBe(1)
    expect(poolQueries).toBe(0)
  })

  test('拒绝 SQLite bundle', async () => {
    const { connection } = mockConnection()

    await expect(migratePostgres(connection, {
      database: 'sqlite',
      migrations: [],
    })).rejects.toBeInstanceOf(FlywayError)
  })
})
