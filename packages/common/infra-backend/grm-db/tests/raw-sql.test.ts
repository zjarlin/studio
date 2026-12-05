import { describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import { openSqlJs } from './support/harness.ts'
import { SystemPostProbe } from './support/models.ts'

const SQL = await initSqlJs()

describe('SqlClient.rawSql', () => {
  test('在客户端和已有事务客户端上执行参数化原生 SQL', async () => {
    const opened = await openSqlJs(SQL as never)
    const db = opened.db
    try {
      db.registerModels('probe', [SystemPostProbe])
      await db.ready()
      await db.connection().query('CREATE TABLE widget (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT)')

      const client = db.client()
      const inserted = await client.rawSql<readonly [number, string]>(
        'INSERT INTO widget (label) VALUES (?) RETURNING id, label',
        ['first'],
      )
      expect(inserted).toEqual([[1, 'first']])

      const selected = await client.rawSql<readonly [number, string]>(
        'SELECT id, label FROM widget WHERE label = ?',
        ['first'],
      )
      expect(selected).toEqual([[1, 'first']])

      const transactionSelected = await db.transaction(async ({ sql }) => (
        await sql.rawSql<readonly [number, string]>('SELECT id, label FROM widget')
      ))
      expect(transactionSelected).toEqual([[1, 'first']])

      const updated = await client.rawSql('UPDATE widget SET label = ? WHERE id = ?', ['second', 1])
      expect(updated).toEqual([])
    } finally {
      await opened.dispose()
    }
  })
})

