import { createMemoryDatabase } from '../backend/sqlite-memory.ts'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EntityManager } from '@ts-grm/core'
import { FilterManager } from '@ts-grm/sql'
import { Db, type DbConnection, type DbOpenContext } from '../backend/index.ts'
import { betterSqliteDriver } from '../backend/driver/better-sqlite3.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'
import { SystemPostProbe } from './support/models.ts'

/**
 * `SqlClient.rawSql` 的双方言验收。
 *
 * 断言只看调用方拿得到的形状：
 *
 * - `SELECT` / `... RETURNING` 回**数组行**的数组，列序就是 SQL 里的列序；
 * - `CREATE` / `UPDATE` / `DELETE` 不带 `RETURNING` 时回空数组；
 * - 事务会话里的 `rawSql` 与 ORM 共用同一条连接，能看到未提交的写，抛错会一起回滚；
 * - sql.js 文件库上，池上写会落盘，事务里的写只在提交后落盘。
 *
 * 不改写成对象行：上游执行器返回的就是 `DataRow = ReadonlyArray<any>`，事务内外
 * 保持同一种形状，调用方不需要按「在不在事务里」换取值方式。
 */

let sequence = 0
function tableName(prefix: string): string {
  sequence += 1
  return `t_raw_sql_${prefix}_${process.pid}_${sequence}`
}

interface SelectRow extends ReadonlyArray<unknown> {
  0: number
  1: string
}

describe('SqlClient.rawSql（sql.js）', () => {
  const table = tableName('sqljs')
  let opened: Awaited<ReturnType<typeof openSqlJs>>
  let db: Db

  beforeAll(async () => {
    opened = await openSqlJs()
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
  })

  afterAll(async () => {
    await opened.dispose()
  })

  test('DDL / 参数化读写 / 事务共享连接', async () => {
    const client = db.client()
    const created = await client.rawSql(
      `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT, at TEXT, flag INTEGER)`,
    )
    expect(created).toEqual([])

    const inserted = await client.rawSql<SelectRow>(
      `INSERT INTO ${table} (id, label) VALUES (?, ?) RETURNING id, label`,
      [1, 'first'],
    )
    expect(inserted).toEqual([[1, 'first']])

    const selected = await client.rawSql<SelectRow>(
      `SELECT id, label FROM ${table} WHERE label = ?`,
      ['first'],
    )
    expect(selected).toEqual([[1, 'first']])

    // 占位符由 rawSql 归一：sql.js 上也接受 PostgreSQL 写法的 $1。
    expect(await client.rawSql<SelectRow>(
      `SELECT id, label FROM ${table} WHERE label = $1`,
      ['first'],
    )).toEqual([[1, 'first']])

    // 编号占位可以重复使用同一个绑定值。
    expect(await client.rawSql<readonly [number]>(`SELECT id FROM ${table} WHERE label = ?1 OR label = ?1`, ['first']))
      .toEqual([[1]])

    const transactionSelected = await db.transaction(async ({ sql }) => {
      // `Date` / 布尔走与池上执行器同一份参数归一；sql.js 的 `bind` 不认这两种 JS 值。
      await sql.rawSql(
        `INSERT INTO ${table} (id, label, at, flag) VALUES (?, ?, ?, ?)`,
        [2, 'transaction', new Date('2026-01-02T03:04:05.000Z'), true],
      )
      return await sql.rawSql<SelectRow>(`SELECT id, label FROM ${table} ORDER BY id`)
    })
    expect(transactionSelected).toEqual([[1, 'first'], [2, 'transaction']])

    const bound = await client.rawSql<readonly [string, number]>(
      `SELECT at, flag FROM ${table} WHERE id = ?`,
      [2],
    )
    expect(bound).toEqual([['2026-01-02 03:04:05', 1]])

    const updated = await client.rawSql(`UPDATE ${table} SET label = ? WHERE id = ?`, ['second', 1])
    expect(updated).toEqual([])

    const deleted = await client.rawSql(`DELETE FROM ${table} WHERE id = ?`, [1])
    expect(deleted).toEqual([])

    await expect(db.transaction(async ({ sql }) => {
      await sql.rawSql(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [3, 'rolled-back'])
      throw new Error('rollback rawSql')
    })).rejects.toThrow('rollback rawSql')
    expect(await client.rawSql<readonly [number]>(`SELECT id FROM ${table} ORDER BY id`)).toEqual([[2]])
  })
})

describe('SqlClient.rawSql（better-sqlite3 文件库）', () => {
  test('池上 rawSql 写语句落到文件；事务回滚不把未提交状态写进文件', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tgm-ext-raw-sql-'))
    const location = join(directory, 'database.sqlite')
    const context: DbOpenContext = {
      entityManager: EntityManager.combine(SystemPostProbe, SystemPostProbe),
      filterManager: new FilterManager(),
    }
    try {
      const first = betterSqliteDriver.connect({ location })
      const firstSql = first.sql(context)
      await firstSql.rawSql('CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)')
      await firstSql.rawSql('INSERT INTO widget (id, label) VALUES (?, ?)', [1, 'persisted'])
      await first.close()

      const second = betterSqliteDriver.connect({ location })
      const secondSql = second.sql(context)
      expect(await secondSql.rawSql<readonly [number, string]>('SELECT id, label FROM widget')).toEqual([[1, 'persisted']])
      await expect(second.transaction(async ({ sql }) => {
        await sql.rawSql('INSERT INTO widget (id, label) VALUES (?, ?)', [2, 'rolled-back'])
        throw new Error('rollback rawSql')
      }, context)).rejects.toThrow('rollback rawSql')
      await second.close()

      const third = betterSqliteDriver.connect({ location })
      expect(await third.sql(context).rawSql<readonly [number]>('SELECT id FROM widget ORDER BY id')).toEqual([[1]])
      await third.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }, 20_000)

  test('写事务未提交时池上 rawSql 的写与事务互不串行化污染', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tgm-ext-raw-sql-busy-'))
    const location = join(directory, 'database.sqlite')
    const context: DbOpenContext = {
      entityManager: EntityManager.combine(SystemPostProbe, SystemPostProbe),
      filterManager: new FilterManager(),
    }
    try {
      const connection = betterSqliteDriver.connect({ location })
      const client = connection.sql(context)
      await client.rawSql('CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)')

      let transactionEntered: () => void = () => undefined
      const entered = new Promise<void>((resolve) => {
        transactionEntered = resolve
      })
      let releaseTransaction: () => void = () => undefined
      const release = new Promise<void>((resolve) => {
        releaseTransaction = resolve
      })
      const transaction = connection.transaction(async ({ sql }) => {
        await sql.rawSql('INSERT INTO widget (id, label) VALUES (?, ?)', [2, 'rolled-back'])
        transactionEntered()
        await release
        throw new Error('rollback while pool rawSql writes')
      }, context)
      await entered

      // 事务未提交时池上的写必须等它结束（同一份库、同一道串行闸门）。
      const poolWrite = client.rawSql(
        'INSERT INTO widget (id, label) VALUES (?, ?)',
        [1, 'committed'],
      )
      releaseTransaction()
      await expect(transaction).rejects.toThrow('rollback while pool rawSql writes')
      await poolWrite

      const reopened = betterSqliteDriver.connect({ location })
      expect(await reopened.sql(context).rawSql<readonly [number]>(
        'SELECT id FROM widget ORDER BY id',
      )).toEqual([[1]])
      await reopened.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }, 20_000)
})

describe('SqlClient.rawSql（PostgreSQL）', () => {
  const table = tableName('pg')
  let opened: Awaited<ReturnType<typeof openPostgres>>
  let db: Db

  beforeAll(async () => {
    opened = await openPostgres({ database: 'wt_grm_db_test' })
    db = opened.db
    db.registerModels('probe', [SystemPostProbe])
    await db.ready()
    await db.connection().query(`DROP TABLE IF EXISTS ${table}`)
  })

  afterAll(async () => {
    await db.connection().query(`DROP TABLE IF EXISTS ${table}`)
    await opened.dispose()
  })

  test('DDL / 参数化读写 / 事务共享连接', async () => {
    const client = db.client()
    const created = await client.rawSql(
      `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`,
    )
    expect(created).toEqual([])

    const inserted = await client.rawSql<SelectRow>(
      `INSERT INTO ${table} (id, label) VALUES ($1, $2) RETURNING id, label`,
      [1, 'first'],
    )
    expect(inserted).toEqual([[1, 'first']])

    const selected = await client.rawSql<SelectRow>(
      `SELECT id, label FROM ${table} WHERE label = $1`,
      ['first'],
    )
    expect(selected).toEqual([[1, 'first']])

    const transactionSelected = await db.transaction(async ({ sql }) => {
      await sql.rawSql(`INSERT INTO ${table} (id, label) VALUES ($1, $2)`, [2, 'transaction'])
      return await sql.rawSql<SelectRow>(`SELECT id, label FROM ${table} ORDER BY id`)
    })
    expect(transactionSelected).toEqual([[1, 'first'], [2, 'transaction']])

    const updated = await client.rawSql(`UPDATE ${table} SET label = $1 WHERE id = $2`, ['second', 1])
    expect(updated).toEqual([])

    const deleted = await client.rawSql(`DELETE FROM ${table} WHERE id = $1`, [1])
    expect(deleted).toEqual([])

    await expect(db.transaction(async ({ sql }) => {
      await sql.rawSql(`INSERT INTO ${table} (id, label) VALUES ($1, $2)`, [3, 'rolled-back'])
      throw new Error('rollback rawSql')
    })).rejects.toThrow('rollback rawSql')
    expect(await client.rawSql<readonly [number]>(`SELECT id FROM ${table} ORDER BY id`)).toEqual([[2]])
  })
})
