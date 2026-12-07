import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import initSqlJs from 'sql.js'
import { EntityManager } from '@ts-grm/core'
import { FilterManager } from '@ts-grm/sql'
import { Db, type DbConnection, type DbOpenContext } from '../backend/index.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'
import { nodeSqliteFileReader, nodeSqliteFileWriter } from '../backend/sqlite-file-writer.ts'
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
    const SQL = await initSqlJs()
    opened = await openSqlJs(SQL as never)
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

describe('SqlClient.rawSql（sql.js 文件落盘）', () => {
  // sql.js 文件库每次落盘都要完整导出并写盘；CI 上实测可达数秒，默认 5 秒是边界。
  test('池上 rawSql 写语句落盘；事务回滚不把未提交状态写进文件', async () => {
    const SQL = await initSqlJs()
    const directory = await mkdtemp(join(tmpdir(), 'grm-db-raw-sql-'))
    const location = join(directory, 'database.sqlite')
    const context: DbOpenContext = {
      entityManager: EntityManager.combine(SystemPostProbe, SystemPostProbe),
      filterManager: new FilterManager(),
    }
    const open = (databaseBytes?: Uint8Array): DbConnection => sqljsDriver.connect({
      host: '',
      port: 1,
      database: '',
      user: '',
      password: '',
      connectionTimeoutMillis: 10_000,
      sqlJs: SQL as never,
      location,
      persistWriter: nodeSqliteFileWriter,
      fileReader: nodeSqliteFileReader,
      ...(databaseBytes === undefined ? {} : { databaseBytes }),
    })
    try {
      const first = open()
      const firstSql = first.sql(context)
      await firstSql.rawSql('CREATE TABLE widget (id INTEGER PRIMARY KEY, label TEXT)')
      await firstSql.rawSql('INSERT INTO widget (id, label) VALUES (?, ?)', [1, 'persisted'])
      await first.close()

      const second = open(await nodeSqliteFileReader.read(location))
      const secondSql = second.sql(context)
      expect(await secondSql.rawSql<readonly [number, string]>('SELECT id, label FROM widget')).toEqual([[1, 'persisted']])
      await expect(second.transaction(async ({ sql }) => {
        await sql.rawSql('INSERT INTO widget (id, label) VALUES (?, ?)', [2, 'rolled-back'])
        throw new Error('rollback rawSql')
      }, context)).rejects.toThrow('rollback rawSql')
      await second.close()

      const third = open(await nodeSqliteFileReader.read(location))
      const thirdSql = third.sql(context)
      expect(await thirdSql.rawSql<readonly [number]>('SELECT id FROM widget ORDER BY id')).toEqual([[1]])
      await third.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }, 20_000)

  test('写事务未提交时池上 rawSql 的落盘不会撞 export busy', async () => {
    const SQL = await initSqlJs()
    const directory = await mkdtemp(join(tmpdir(), 'grm-db-raw-sql-busy-'))
    const location = join(directory, 'database.sqlite')
    const context: DbOpenContext = {
      entityManager: EntityManager.combine(SystemPostProbe, SystemPostProbe),
      filterManager: new FilterManager(),
    }
    const open = (databaseBytes?: Uint8Array): DbConnection => sqljsDriver.connect({
      host: '',
      port: 1,
      database: '',
      user: '',
      password: '',
      connectionTimeoutMillis: 10_000,
      sqlJs: SQL as never,
      location,
      persistWriter: nodeSqliteFileWriter,
      fileReader: nodeSqliteFileReader,
      ...(databaseBytes === undefined ? {} : { databaseBytes }),
    })
    try {
      const connection = open()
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

      // 事务已提交写锁、尚未回滚。池上的 rawSql 在事务结束后才拿得到执行权，
      // 但它的落盘必须在**同一个**串行区间里：否则下一次事务可以在
      // `COMMIT` 与 `database.export()` 之间开始，导出报 `SQLite is busy or locked`。
      const poolWrite = client.rawSql(
        'INSERT INTO widget (id, label) VALUES (?, ?)',
        [1, 'committed'],
      )
      releaseTransaction()
      await expect(transaction).rejects.toThrow('rollback while pool rawSql writes')
      await poolWrite

      const reopened = open(await nodeSqliteFileReader.read(location))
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
