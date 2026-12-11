import { describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { grmDriverOf } from '../../backend/drivers.ts'
import { betterSqliteDriver } from '../../backend/driver/better-sqlite3.ts'
import { openNodeConnection } from '../../backend/node-connection.ts'
import { rawSqlOpenContext } from '../../backend/raw-sql-context.ts'

describe('better-sqlite3 驱动', () => {
  test('Bun 1.4.5 上能建表、写入、回滚，并且外键默认打开', async () => {
    expect(grmDriverOf('sqlite')).toBe('better-sqlite3')
    const db = betterSqliteDriver.connect({})
    try {
      expect(db.driver).toBe('better-sqlite3')
      expect(db.dialect).toBe('sqlite')
      await db.query('create table parent(id integer primary key)')
      await db.query('create table child(id integer primary key, parent_id integer references parent(id))')
      await db.query('insert into parent(id) values (?)', [1])
      const inserted = await db.query('insert into child(id, parent_id) values (?, ?)', [1, 1])
      expect(inserted.rowCount).toBe(1)
      await expect(db.query('insert into child(id, parent_id) values (?, ?)', [2, 9])).rejects.toThrow(/FOREIGN KEY/i)
      await db.transaction(async (session) => {
        await session.query('insert into parent(id) values (?)', [2])
        throw new Error('回滚')
      }).catch((error: unknown) => {
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toBe('回滚')
      })
      const left = await db.query<{ id: number }>('select id from parent order by id')
      expect(left.rows.map((row) => row.id)).toEqual([1])
      const sql = db.sql(rawSqlOpenContext())
      const raw = await sql.rawSql('select id from parent')
      expect(raw).toEqual([[1]])
    } finally {
      await db.close()
    }
  })

  test('文件库关闭后再打开仍能读到写入', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'wt-better-sqlite-'))
    const location = join(directory, 'nested', 'app.sqlite')
    try {
      const opened = await openNodeConnection({ dialect: 'sqlite', location })
      await opened.query('create table note(id integer primary key, body text)')
      await opened.query('insert into note(body) values (?)', ['kept'])
      await opened.close()
      const again = betterSqliteDriver.connect({ location })
      try {
        const rows = await again.query<{ body: string }>('select body from note')
        expect(rows.rows).toEqual([{ body: 'kept' }])
      } finally {
        await again.close()
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
