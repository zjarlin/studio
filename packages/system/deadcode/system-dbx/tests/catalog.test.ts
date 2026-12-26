import { describe, expect, test } from 'bun:test'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { betterSqliteDriver } from '@zjarlin/tgm-ext/better-sqlite3'
import type { DbConnection } from '@zjarlin/tgm-ext/contract'

import { listColumns, listTables, type CatalogConnection } from '../backend/catalog.ts'

async function catalogOf(connection: DbConnection): Promise<CatalogConnection> {
  return {
    dialect: connection.dialect,
    rawSql: async (text, params) => {
      let rows: readonly (readonly unknown[])[] = []
      await connection.transaction(async (session) => {
        rows = await session.sql.rawSql(text, params ?? [])
      })
      return rows
    },
  }
}

/**
 * 表/列内省的 **SQLite 侧**验收。
 *
 * PostgreSQL 侧的证据在真库上（`docs/features/sql-workbench`），这里守的是
 * 「归一化只看一处」那半边 —— 它们在两种方言上的**入口**不同
 * （`information_schema` vs `pragma_table_info`），出口必须是同一个形状。
 *
 * 三条判据都针对会静默错的地方：
 *
 * 1. **表名是数据**：带空格、引号、中文的表名必须能查（参数绑定，不是拼接）。
 * 2. **复合主键给 `null`**：给其中一列会让「按主键排序」生成一条错 SQL。
 * 3. **主键列恒非空**：`pragma` 对 `INTEGER PRIMARY KEY` 报 `notnull = 0`，
 *    照抄会让同一张表在两种方言上给出两种「可空」。
 */


async function db(): Promise<DbConnection> {
  const connection = betterSqliteDriver.connect({ sqlJsDatabase: createMemoryDatabase().native })
  await connection.query('create table widget (id integer primary key, label text, qty integer)')
  await connection.query('create table pair (left_key text not null, right_key text not null, note text, primary key (left_key, right_key))')
  await connection.query('create table nokey (a int, b int)')
  await connection.query('create table "Odd Name" (id integer primary key, "Weird" text)')
  // 内部表必须被排掉：`sqlite_*` 不是用户表。
  await connection.query('create table seq_probe (id integer primary key autoincrement, v text)')
  return connection
}

describe('表清单', () => {
  test('只列用户表（内部 sqlite_* 排掉），列数与单列主键正确', async () => {
    const connection = await db()
    try {
      const tables = await listTables(await catalogOf(connection))
      const byName = new Map(tables.map((entry) => [entry.table, entry]))
      expect([...byName.keys()]).toEqual(['Odd Name', 'nokey', 'pair', 'seq_probe', 'widget'])
      // 每一张的内部表都不在清单里（`sqlite_sequence` 是 AUTOINCREMENT 建出来的）。
      expect([...byName.keys()].some((name) => name.startsWith('sqlite_'))).toBe(false)

      expect(byName.get('widget')).toEqual({ table: 'widget', columnCount: 3, primaryKey: 'id' })
      // 复合主键：没有「哪一列是主键」这个答案，给 null 而不是挑一个。
      expect(byName.get('pair')).toEqual({ table: 'pair', columnCount: 3, primaryKey: null })
      expect(byName.get('nokey')).toEqual({ table: 'nokey', columnCount: 2, primaryKey: null })
      expect(byName.get('seq_probe')).toEqual({ table: 'seq_probe', columnCount: 2, primaryKey: 'id' })
      // 带空格与引号附近的表名照样取得到（判据是参数绑定，不是拼串）。
      expect(byName.get('Odd Name')).toEqual({ table: 'Odd Name', columnCount: 2, primaryKey: 'id' })
    } finally {
      await connection.close()
    }
  })
})

describe('列清单', () => {
  test('主键列恒非空、rowid 别名标成 generated', async () => {
    const connection = await db()
    try {
      const columns = await listColumns(await catalogOf(connection), 'widget')
      expect(columns.map((column) => column.name)).toEqual(['id', 'label', 'qty'])
      // `pragma` 对 `INTEGER PRIMARY KEY` 报 notnull = 0，但那一列永远读不出 NULL。
      expect(columns[0]).toMatchObject({ name: 'id', primaryKey: true, nullable: false, generated: true })
      expect(columns[1]).toMatchObject({ name: 'label', primaryKey: false, nullable: true, generated: false })
    } finally {
      await connection.close()
    }
  })

  test('表名带空格与引号也能查（参数绑定，不是拼串注入）', async () => {
    const connection = await db()
    try {
      const columns = await listColumns(await catalogOf(connection), 'Odd Name')
      expect(columns.map((column) => column.name)).toEqual(['id', 'Weird'])
      // 反例：把这段当表名拼进 SQL 会语法错或注入。走参数就不会。
      expect(await listColumns(await catalogOf(connection), "x' or '1'='1")).toEqual([])
    } finally {
      await connection.close()
    }
  })

  test('表不存在 → 空数组（不抛：左树点到已删的表是常态）', async () => {
    const connection = await db()
    try {
      expect(await listColumns(await catalogOf(connection), 'no_such_table')).toEqual([])
      // 空表名也不许把整张库的列捞出来。
      expect(await listColumns(await catalogOf(connection), '')).toEqual([])
    } finally {
      await connection.close()
    }
  })

  test('默认值原文与类型名照抄库上写的', async () => {
    const connection = await db()
    try {
      await connection.query("create table defaults (id integer primary key, flag text not null default 'x')")
      const columns = await listColumns(await catalogOf(connection), 'defaults')
      expect(columns[1]).toMatchObject({ name: 'flag', dataType: 'TEXT', nullable: false, default: "'x'" })
      expect(columns[0]?.default).toBeNull()
    } finally {
      await connection.close()
    }
  })
})
