import { describe, expect, test } from 'bun:test'
import { FlywayError } from '../../backend/errors.ts'
import {
  analyzeMigrations,
  checksumFlyway,
  compareMigrations,
  compareVersions,
  createHistoryTableSql,
  executeMigrationSql,
  historyTableIdentifier,
  maxVersion,
  nextInstalledRank,
  normaliseHistoryRow,
  parseMigrationFilename,
  quoteIdentifier,
  sortMigrations,
  validateMigrationBundle,
  versionsEqual,
} from '../../backend/flyway.ts'
import type {
  FlywayErrorCode,
  HistoryRow,
  MigrationBundle,
  MigrationDefinition,
} from '../../backend/types.ts'

// 构造 checksum 自洽的迁移定义。
function createMigration(script: string, sql: string): MigrationDefinition {
  const parsed = parseMigrationFilename(script)
  return {
    ...parsed,
    sql,
    checksum: checksumFlyway(sql),
  }
}

// 构造 PostgreSQL 迁移 bundle。
function createBundle(...migrations: MigrationDefinition[]): MigrationBundle {
  return {
    database: 'postgres',
    migrations,
  }
}

// 构造完整历史行，测试可按需覆盖字段。
function createHistoryRow(overrides: Partial<HistoryRow> = {}): HistoryRow {
  const row: HistoryRow = {
    installedRank: 1,
    version: null,
    description: 'refresh views',
    type: 'SQL',
    script: 'R__refresh_views.sql',
    checksum: 0,
    installedBy: 'tester',
    installedOn: '2026-11-18 00:00:00',
    executionTime: 1,
    success: true,
  }
  return {
    ...row,
    ...overrides,
  }
}

// 执行同步断言并返回分类错误。
function captureFlywayError(run: () => unknown): FlywayError {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(FlywayError)
    return error as FlywayError
  }
  throw new Error('预期抛出 FlywayError')
}

// 验证错误代码以及消息中的四类上下文。
function expectFlywayError(
  run: () => unknown,
  code: FlywayErrorCode,
): FlywayError {
  const error = captureFlywayError(run)
  expect(error.code).toBe(code)
  expect(error.message).toContain('version=')
  expect(error.message).toContain('description=')
  expect(error.message).toContain('expected=')
  expect(error.message).toContain('actual=')
  return error
}

describe('Flyway checksum', () => {
  test('计算 signed int32 CRC32', () => {
    expect(checksumFlyway('select 1;')).toBe(-690524359)
    expect(checksumFlyway('')).toBe(0)
  })

  test('去掉行尾换行后逐行拼接', () => {
    const expected = checksumFlyway('select 1;select 2;')

    expect(checksumFlyway('select 1;\nselect 2;')).toBe(expected)
    expect(checksumFlyway('select 1;\r\nselect 2;')).toBe(expected)
    expect(checksumFlyway('select 1;\rselect 2;')).toBe(expected)
    expect(checksumFlyway('select 1;\nselect 2;\n')).toBe(expected)
    expect(checksumFlyway('select 1;\nselect 2;')).toBe(-593479011)
  })

  test('只过滤第一行开头的 UTF-8 BOM', () => {
    const plain = checksumFlyway('select 1;\nselect 2;')

    expect(checksumFlyway('\uFEFFselect 1;\nselect 2;')).toBe(plain)
    expect(checksumFlyway('select 1;\n\uFEFFselect 2;')).not.toBe(
      checksumFlyway('select 1;\nselect 2;'),
    )
  })
})

describe('迁移文件解析与版本比较', () => {
  test('解析 versioned 文件名并规范化版本和描述', () => {
    expect(parseMigrationFilename('V2_1__create_user_table.sql')).toEqual({
      kind: 'versioned',
      version: '2.1',
      description: 'create user table',
      script: 'V2_1__create_user_table.sql',
    })
  })

  test('从绝对路径解析迁移文件名，并规范化日期版本', () => {
    expect(parseMigrationFilename('/srv/db/migration/V20261106_190000__fix_navigation_anchors.sql')).toEqual({
      kind: 'versioned',
      version: '20261106.190000',
      description: 'fix navigation anchors',
      script: 'V20261106_190000__fix_navigation_anchors.sql',
    })
  })

  test('解析 repeatable 文件名', () => {
    expect(parseMigrationFilename('R__refresh_materialized_views.sql')).toEqual({
      kind: 'repeatable',
      version: null,
      description: 'refresh materialized views',
      script: 'R__refresh_materialized_views.sql',
    })
  })

  test('拒绝不符合 Flyway 规范的文件名', () => {
    expectFlywayError(() => parseMigrationFilename('V2-create-users.sql'), 'validation')
    expectFlywayError(() => parseMigrationFilename('R__.sql'), 'validation')
  })

  test('使用 BigInt 分段比较并忽略尾零与缺省零段', () => {
    expect(versionsEqual('1', '1.0.0')).toBe(true)
    expect(compareVersions('1.0.1', '1')).toBe(1)
    expect(compareVersions('1_10', '1.9')).toBe(1)
    expect(
      compareVersions('900719925474099312345', '900719925474099312344'),
    ).toBe(1)
  })

  test('versioned 在前并按语义版本排序，repeatable 最后', () => {
    const versionTen = createMigration('V10__ten.sql', 'select 10;')
    const repeatable = createMigration('R__refresh_views.sql', 'select 3;')
    const versionTwo = createMigration('V2__two.sql', 'select 2;')

    const sorted = sortMigrations([repeatable, versionTen, versionTwo])

    expect(sorted.map((migration) => migration.script)).toEqual([
      'V2__two.sql',
      'V10__ten.sql',
      'R__refresh_views.sql',
    ])
    expect(compareVersions('2.0.0', '2')).toBe(0)
    expect(compareMigrations(versionTwo, versionTen)).toBeLessThan(0)
  })
})

describe('迁移 bundle 校验', () => {
  test('拒绝语义重复的 versioned 版本', () => {
    const first = createMigration('V1__create_users.sql', 'select 1;')
    const second = createMigration('V1_0__create_roles.sql', 'select 2;')

    expectFlywayError(() => validateMigrationBundle(createBundle(first, second)), 'duplicate')
  })

  test('拒绝重复的 repeatable 描述', () => {
    const migration = createMigration('R__refresh_views.sql', 'select 1;')

    expectFlywayError(() => validateMigrationBundle(createBundle(migration, migration)), 'duplicate')
  })

  test('拒绝 bundle 与迁移定义数据库不一致', () => {
    const migration = createMigration('V1__create_users.sql', 'select 1;')
    const sqliteMigration: MigrationDefinition = {
      ...migration,
      database: 'sqlite',
    }

    expectFlywayError(() => validateMigrationBundle(createBundle(sqliteMigration)), 'validation')
  })

  test('拒绝 checksum 与 SQL 不一致的无效条目', () => {
    const migration = createMigration('V1__create_users.sql', 'select 1;')
    const invalidMigration: MigrationDefinition = {
      ...migration,
      checksum: migration.checksum + 1,
    }

    expectFlywayError(() => validateMigrationBundle(createBundle(invalidMigration)), 'checksum')
  })
})

describe('迁移分析', () => {
  test('空 history 按 versioned 再 repeatable 返回全部 pending', () => {
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const repeatable = createMigration('R__refresh_views.sql', 'select 3;')
    const versionOne = createMigration('V1__users.sql', 'select 1;')

    const analysis = analyzeMigrations(
      createBundle(versionTwo, repeatable, versionOne),
      [],
    )

    expect(analysis.pending.map((migration) => migration.script)).toEqual([
      'V1__users.sql',
      'V2__orders.sql',
      'R__refresh_views.sql',
    ])
    expect(analysis.missing).toEqual([])
    expect(analysis.future).toEqual([])
  })

  test('既有 history 中 checksum 一致的迁移被跳过', () => {
    const versionOne = createMigration('V1__users.sql', 'select 1;')
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const history = [
      createHistoryRow({
        installedRank: 1,
        version: '1',
        description: 'users',
        script: versionOne.script,
        checksum: versionOne.checksum,
      }),
    ]

    const analysis = analyzeMigrations(createBundle(versionOne, versionTwo), history)

    expect(analysis.pending.map((migration) => migration.script)).toEqual(['V2__orders.sql'])
  })

  test('区分 missing，并只在 ignoreMissing 时接受', () => {
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const history = [
      createHistoryRow({
        version: '1',
        description: 'legacy users',
        script: 'V1__legacy_users.sql',
        checksum: 123,
      }),
    ]

    expectFlywayError(() => analyzeMigrations(createBundle(versionTwo), history), 'missing')
    const analysis = analyzeMigrations(createBundle(versionTwo), history, {
      ignoreMissing: true,
    })
    expect(analysis.missing.map((row) => row.version)).toEqual(['1'])
    expect(analysis.pending.map((migration) => migration.script)).toEqual(['V2__orders.sql'])
  })

  test('future 默认被忽略，但仍计入已应用最高版本', () => {
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const history = [
      createHistoryRow({
        version: '3',
        description: 'future orders',
        script: 'V3__future_orders.sql',
        checksum: 345,
      }),
    ]

    // Flyway 的默认 `ignoreMigrationPatterns` 就是 `*:future`，Kotlin 宿主
    // `DatabaseRuntime.migrate()` 无论在 `migrationIgnoreMissing` 的哪个分支都不会
    // 因「数据库比制品新」而失败。这里对齐：future 进返回值供调用方观测，不抛错。
    //
    // 带 `outOfOrder: true` 是为了把「future 不再是错误」与「乱序仍被拒绝」分开验证；
    // 乱序这条语义由下一个用例单独覆盖。
    for (const options of [{ outOfOrder: true }, { outOfOrder: true, ignoreMissing: true }]) {
      const analysis = analyzeMigrations(createBundle(versionTwo), history, options)
      expect(analysis.future.map((row) => row.version)).toEqual(['3'])
      expect(analysis.missing).toEqual([])
      expect(analysis.pending.map((migration) => migration.script)).toEqual(['V2__orders.sql'])
    }
  })

  test('future 行参与乱序判定，退版部署仍被拒绝', () => {
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const history = [
      createHistoryRow({
        version: '3',
        description: 'future orders',
        script: 'V3__future_orders.sql',
        checksum: 345,
      }),
    ]

    // 忽略 future **不等于**放过它：已应用最高版本是 3，V2 低于它就属于乱序。
    expectFlywayError(
      () => analyzeMigrations(createBundle(versionTwo), history),
      'validation',
    )
    const analysis = analyzeMigrations(createBundle(versionTwo), history, { outOfOrder: true })
    expect(analysis.pending.map((migration) => migration.script)).toEqual(['V2__orders.sql'])
  })

  test('versioned checksum 不一致时即使 ignoreMissing 也必须失败', () => {
    const versionOne = createMigration('V1__users.sql', 'select 1;')
    const history = [
      createHistoryRow({
        version: '1',
        description: 'users',
        script: versionOne.script,
        checksum: versionOne.checksum + 1,
      }),
    ]

    expectFlywayError(
      () => analyzeMigrations(createBundle(versionOne), history, { ignoreMissing: true }),
      'checksum',
    )
  })

  test('success=false 时即使 ignoreMissing 也必须失败', () => {
    const versionOne = createMigration('V1__users.sql', 'select 1;')
    const history = [
      createHistoryRow({
        version: '1',
        description: 'users',
        script: versionOne.script,
        checksum: versionOne.checksum,
        success: false,
      }),
    ]

    expectFlywayError(
      () => analyzeMigrations(createBundle(versionOne), history, { ignoreMissing: true }),
      'failed',
    )
  })

  test('默认拒绝乱序，显式 outOfOrder 时保留 pending', () => {
    const versionOne = createMigration('V1__users.sql', 'select 1;')
    const versionTwo = createMigration('V2__orders.sql', 'select 2;')
    const history = [
      createHistoryRow({
        installedRank: 2,
        version: '2',
        description: 'orders',
        script: versionTwo.script,
        checksum: versionTwo.checksum,
      }),
    ]

    expectFlywayError(() => analyzeMigrations(createBundle(versionOne, versionTwo), history), 'validation')
    const analysis = analyzeMigrations(createBundle(versionOne, versionTwo), history, {
      outOfOrder: true,
    })
    expect(analysis.pending.map((migration) => migration.script)).toEqual(['V1__users.sql'])
  })

  test('repeatable 使用最新 success 行并仅在 checksum 变化时 pending', () => {
    const repeatable = createMigration('R__refresh_views.sql', 'select 2;')
    const unchanged = [
      createHistoryRow({
        installedRank: 1,
        checksum: repeatable.checksum,
      }),
    ]
    const changed = [
      createHistoryRow({
        installedRank: 1,
        checksum: repeatable.checksum,
      }),
      createHistoryRow({
        installedRank: 2,
        checksum: repeatable.checksum + 1,
      }),
    ]
    const absent: HistoryRow[] = []

    expect(analyzeMigrations(createBundle(repeatable), unchanged).pending).toEqual([])
    expect(analyzeMigrations(createBundle(repeatable), changed).pending).toHaveLength(1)
    expect(analyzeMigrations(createBundle(repeatable), absent).pending).toHaveLength(1)
  })
})

describe('历史表兼容', () => {
  test('兼容 snake_case、checksum 字符串和 success 0/1', () => {
    const row = normaliseHistoryRow({
      installed_rank: '5',
      version: '1_2',
      description: 'users',
      type: 'SQL',
      script: 'V1_2__users.sql',
      checksum: '123',
      installed_by: 'flyway',
      installed_on: '2026-11-18T01:02:03Z',
      execution_time: '9',
      success: 1,
    })

    expect(row).toEqual({
      installedRank: 5,
      version: '1.2',
      description: 'users',
      type: 'SQL',
      script: 'V1_2__users.sql',
      checksum: 123,
      installedBy: 'flyway',
      installedOn: '2026-11-18T01:02:03Z',
      executionTime: 9,
      success: true,
    })
    expect(
      normaliseHistoryRow({
        InstalledRank: 1,
        Version: null,
        Description: 'view',
        Type: 'SQL',
        Script: 'R__view.sql',
        Checksum: null,
        InstalledBy: 'flyway',
        InstalledOn: '2026-11-18',
        ExecutionTime: 0,
        Success: 'false',
      }).success,
    ).toBe(false)
  })

  test('计算 next installed rank 和最大版本', () => {
    const history = [
      createHistoryRow({ installedRank: 4, version: '1' }),
      createHistoryRow({ installedRank: 9, version: '2.0' }),
      createHistoryRow({ installedRank: 7, version: '3' }),
    ]

    expect(nextInstalledRank([])).toBe(1)
    expect(nextInstalledRank(history)).toBe(10)
    expect(maxVersion(history)).toBe('3')
  })

  test('生成 Flyway 兼容 DDL 并安全转义 schema 与 table', () => {
    const postgresSql = createHistoryTableSql(
      'postgres',
      'audit"history',
      'tenant"one',
    )
    const sqliteSql = createHistoryTableSql('sqlite')
    const identifier = historyTableIdentifier('postgres', 'audit"history', 'tenant"one')

    expect(identifier).toBe('"tenant""one"."audit""history"')
    expect(postgresSql).toContain('"installed_rank" INT NOT NULL')
    expect(postgresSql).toContain('"success" BOOLEAN NOT NULL')
    expect(postgresSql).toContain('"installed_on" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP')
    // 索引名**不带** schema 限定：`CREATE INDEX "schema"."name"` 在 PostgreSQL 是
    // 语法错误（42601），而索引本来就会随 `ON "schema"."table"` 建在同一 schema 里。
    // 这条断言之前把非法 SQL 当成正确输出固化了下来 —— 单测只比文本、不执行 SQL，
    // 所以只有真的连库跑迁移才会暴露。
    expect(postgresSql).toContain('CREATE INDEX IF NOT EXISTS "audit""history_s_idx"')
    expect(postgresSql).not.toContain('"tenant""one"."audit""history_s_idx"')
    expect(sqliteSql).toContain('CREATE TABLE IF NOT EXISTS "flyway_schema_history"')
    expect(sqliteSql).toContain('"installed_rank" INT NOT NULL')
    expect(quoteIdentifier('a"b')).toBe('"a""b"')
    expectFlywayError(() => quoteIdentifier('bad\nname'), 'validation')
  })
})

describe('迁移 SQL 执行边界', () => {
  test('整段 SQL 仅调用一次执行器，不按分号拆分', async () => {
    const sql = 'CREATE TABLE first_table (id INT);\nCREATE TABLE second_table (id INT);'
    const migration = createMigration('V1__two_statements.sql', sql)
    const statements: string[] = []

    const result = await executeMigrationSql(migration, (statement) => {
      statements.push(statement)
      return 'ok'
    })

    expect(result).toBe('ok')
    expect(statements).toEqual([sql])
  })

  test('执行器异常转换为 execution 分类错误', async () => {
    const migration = createMigration('V1__failure.sql', 'select broken;')
    try {
      await executeMigrationSql(migration, () => {
        throw new Error('database unavailable')
      })
      throw new Error('预期执行失败')
    } catch (error) {
      expect(error).toBeInstanceOf(FlywayError)
      const flywayError = error as FlywayError
      expect(flywayError.code).toBe('execution')
      expect(flywayError.message).toContain('version="1"')
      expect(flywayError.message).toContain('description="failure"')
      expect(flywayError.message).toContain('expected=')
      expect(flywayError.message).toContain('actual=')
    }
  })
})
