import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dto } from '@ts-grm/core'
import initSqlJs from 'sql.js'

import type { DbConnection } from '../backend/contract.ts'
import { sqljsDriver } from '../backend/driver/sqljs.ts'
import { nodeSqliteFileReader, nodeSqliteFileWriter } from '../backend/sqlite-file-writer.ts'
import { openSqlJs } from './support/harness.ts'
import { SystemPostProbe } from './support/models.ts'
import { POST_DDL_SQLITE } from './support/post-fixture.ts'

/**
 * sql.js 并发回归。
 *
 * `sql.js` 只有一份内存库和一个事务状态。原先只给 `query()` 与
 * `transaction()` 排队时，池上的 ts-grm ORM 与 `rawSql` 仍能绕过队列：
 * 事务未提交的行会被池上读到，池上的写还会被卷进别人的事务，随后一起回滚。
 * 这里逐条锁住「所有执行入口共用同一道闸门」。
 */

let SQL: Awaited<ReturnType<typeof initSqlJs>>
let sequence = 0


beforeAll(async () => {
  SQL = await initSqlJs()
})

function tableName(prefix: string): string {
  sequence += 1
  return `t_sqljs_concurrency_${prefix}_${process.pid}_${sequence}`
}

function connect(options: Partial<Parameters<typeof sqljsDriver.connect>[0]> = {}): DbConnection {
  return sqljsDriver.connect({
    host: '',
    port: 1,
    database: '',
    user: '',
    password: '',
    connectionTimeoutMillis: 10_000,
    sqlJs: SQL as never,
    ...options,
  })
}

/** 一个可以被测试显式放行的闸门。 */
function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open: () => void = () => undefined
  const opened = new Promise<void>((resolve) => {
    open = resolve
  })
  return { opened, open }
}

describe('sql.js 事务串行化', () => {
  test('两个并发事务都成功，后到者等待前一个提交', async () => {
    const db = connect()
    const table = tableName('both')
    await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
    const entered = gate()
    const release = gate()

    const first = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'first'])
      entered.open()
      await release.opened
    })
    await entered.opened
    const second = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [2, 'second'])
    })

    await Bun.sleep(20)
    expect(await Promise.race([second.then(() => 'settled'), Bun.sleep(1).then(() => 'waiting')])).toBe('waiting')
    release.open()
    await Promise.all([first, second])
    expect((await db.query<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }])
    await db.close()
  })

  test('一个事务回滚不影响另一个事务的写入', async () => {
    const db = connect()
    const table = tableName('rollback')
    await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
    const entered = gate()
    const release = gate()

    const failing = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'rolled-back'])
      entered.open()
      await release.opened
      throw new Error('业务失败')
    })
    await entered.opened
    const succeeding = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [2, 'kept'])
    })

    release.open()
    await expect(failing).rejects.toThrow('业务失败')
    await succeeding
    expect((await db.query<{ id: number }>(`SELECT id FROM ${table}`)).rows).toEqual([{ id: 2 }])
    await db.close()
  })

  test('事务期间池上写等待，事务回滚后写入仍保留', async () => {
    const db = connect()
    const table = tableName('pool_write')
    await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
    const entered = gate()
    const release = gate()

    const transaction = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'transaction'])
      entered.open()
      await release.opened
      throw new Error('rollback transaction')
    })
    await entered.opened
    const poolWrite = db.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [2, 'pool'])

    await Bun.sleep(20)
    expect(await Promise.race([poolWrite.then(() => 'settled'), Bun.sleep(1).then(() => 'waiting')])).toBe('waiting')
    release.open()
    await expect(transaction).rejects.toThrow('rollback transaction')
    await poolWrite
    expect((await db.query<{ id: number }>(`SELECT id FROM ${table}`)).rows).toEqual([{ id: 2 }])
    await db.close()
  })

  test('事务回调内调用连接的 query() 不死锁，并参与同一事务', async () => {
    const db = connect()
    const table = tableName('nested')
    await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)

    await db.transaction(async () => {
      await db.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'nested'])
      const inside = await db.query<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)
      expect(inside.rows).toEqual([{ n: 1 }])
    })
    expect((await db.query<{ id: number }>(`SELECT id FROM ${table}`)).rows).toEqual([{ id: 1 }])

    await expect(db.transaction(async () => {
      await db.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [2, 'nested-rollback'])
      throw new Error('nested rollback')
    })).rejects.toThrow('nested rollback')
    expect((await db.query<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`)).rows).toEqual([{ id: 1 }])
    await db.close()
  })
})

describe('sql.js 池上 ts-grm 与原生 SQL', () => {
  test('事务期间池上 ORM 读不看到未提交数据', async () => {
    const opened = await openSqlJs(SQL as never)
    const db = opened.db
    db.registerModels(`sqljs-concurrency-${process.pid}`, [SystemPostProbe])
    await db.ready()
    const connection = db.connection()
    await connection.query(POST_DDL_SQLITE)
    await connection.query(
      `INSERT INTO system_post_probe (id, create_time, update_time, updater, creator, code, name, sort, remark, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, '2026-01-01 00:00:00', null, 1, 1, 'outside', null, null, null, 0],
    )
    const view = dto.view(SystemPostProbe, (column) => [column.id, column.code])
    const entered = gate()
    const release = gate()

    const transaction = db.transaction(async ({ query }) => {
      await query(
        `INSERT INTO system_post_probe (id, create_time, updater, creator, code, status) VALUES (?, ?, ?, ?, ?, ?)`,
        [2, '2026-01-01 00:00:00', 1, 1, 'inside', 0],
      )
      entered.open()
      await release.opened
    })
    await entered.opened

    let poolRead: Promise<{ code: string }[] | 'waiting'> = db
      .client()
      .findMany(view, {})
      .then((rows) => rows as { code: string }[])
    poolRead = Promise.race([poolRead, Bun.sleep(1).then(() => 'waiting' as const)])
    expect(await poolRead).toBe('waiting')

    release.open()
    await transaction
    const rows = await db.client().findMany(view, {})
    expect((rows as { code: string }[]).map((row) => row.code).sort()).toEqual(['inside', 'outside'])
    await opened.dispose()
  })

  test('withNaming() 视图与主连接共享同一队列', async () => {
    const db = connect()
    const table = tableName('naming')
    await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
    const view = db.withNaming?.({})
    expect(view).toBeDefined()
    const entered = gate()
    const release = gate()

    const transaction = db.transaction(async (session) => {
      await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'view'])
      entered.open()
      await release.opened
    })
    await entered.opened
    const viewRead = view!.query<{ id: number }>(`SELECT id FROM ${table}`)

    await Bun.sleep(20)
    expect(await Promise.race([viewRead.then(() => 'settled'), Bun.sleep(1).then(() => 'waiting')])).toBe('waiting')
    release.open()
    await transaction
    expect((await viewRead).rows).toEqual([{ id: 1 }])
    await db.close()
  })
})

describe('sql.js 文件落盘并发', () => {
  test('事务与池上写并发时不触发 export busy', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'grm-db-sqljs-concurrency-'))
    const location = join(directory, 'database.sqlite')
    try {
      const db = connect({
        location,
        persistWriter: nodeSqliteFileWriter,
        fileReader: nodeSqliteFileReader,
      })
      const table = tableName('file')
      await db.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, label TEXT)`)
      const entered = gate()
      const release = gate()

      const transaction = db.transaction(async (session) => {
        await session.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [1, 'transaction'])
        entered.open()
        await release.opened
      })
      await entered.opened
      const poolWrite = db.query(`INSERT INTO ${table} (id, label) VALUES (?, ?)`, [2, 'pool'])
      release.open()
      await Promise.all([transaction, poolWrite])
      await db.close()

      const bytes = await nodeSqliteFileReader.read(location)
      const reopened = connect({
        location,
        persistWriter: nodeSqliteFileWriter,
        fileReader: nodeSqliteFileReader,
        ...(bytes === undefined ? {} : { databaseBytes: bytes }),
      })
      expect((await reopened.query<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }])
      await reopened.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
