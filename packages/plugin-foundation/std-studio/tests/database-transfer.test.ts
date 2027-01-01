import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { createDatabaseTransfer } from '@zjarlin/database-transfer'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'

test('宿主 SQLite 端口可完成含外键的数据库快照导出与覆盖恢复', async () => {
    const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
    try {
        await db.query('CREATE TABLE sample(id INTEGER PRIMARY KEY, name TEXT, payload BLOB)')
        await db.query(`
            CREATE TABLE child(
                id INTEGER PRIMARY KEY,
                sample_id INTEGER NOT NULL REFERENCES sample(id),
                note TEXT NOT NULL
            )
        `)
        await db.query('INSERT INTO sample(id, name, payload) VALUES(?, ?, ?)', [
            1,
            'source',
            new Uint8Array([4, 5, 6])
        ])
        await db.query('INSERT INTO child(id, sample_id, note) VALUES(?, ?, ?)', [3, 1, 'north'])
        const transfer = createDatabaseTransfer(db)
        const snapshot = await transfer.export()

        await db.query('DELETE FROM child')
        await db.query('DELETE FROM sample')
        await db.query('INSERT INTO sample(id, name) VALUES(?, ?)', [9, 'stale'])
        const summary = await transfer.import(snapshot)
        expect(summary).toEqual({ tables: 2, rows: 2 })

        const samples = await db.query<{ id: number; name: string; payload: Uint8Array }>(
            'SELECT id, name, payload FROM sample'
        )
        expect(samples).toHaveLength(1)
        expect(samples[0]?.name).toBe('source')
        expect([...(samples[0]?.payload ?? [])]).toEqual([4, 5, 6])
        const children = await db.query<{ sample_id: number; note: string }>(
            'SELECT sample_id, note FROM child'
        )
        expect(children).toEqual([{ sample_id: 1, note: 'north' }])
    } finally {
        await db.close()
    }
})
