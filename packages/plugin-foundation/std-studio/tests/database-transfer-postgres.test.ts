import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { createDatabaseTransfer } from '@zjarlin/database-transfer'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'

const postgresUrl = process.env.STD_TEST_DATABASE_URL ?? ''

test.skipIf(!postgresUrl)('PostgreSQL 真库完成 JSON、数组、外键和 identity 序列往返', async () => {
    const db = await openDatabase(postgresUrl, { postgresDriver, bunSqliteDriver })
    try {
        await db.query('DROP SCHEMA IF EXISTS database_transfer_test CASCADE')
        await db.query('CREATE SCHEMA database_transfer_test')
        await db.query(`
            CREATE TABLE database_transfer_test.parent (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                name TEXT NOT NULL,
                payload JSONB NOT NULL,
                tags INTEGER[] NOT NULL,
                created_at TIMESTAMPTZ NOT NULL,
                generated_name TEXT GENERATED ALWAYS AS (name || '-generated') STORED
            )
        `)
        await db.query(`
            CREATE TABLE database_transfer_test.child (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                parent_id BIGINT NOT NULL REFERENCES database_transfer_test.parent(id),
                note TEXT NOT NULL
            )
        `)
        await db.query(`
            INSERT INTO database_transfer_test.parent(id, name, payload, tags, created_at)
            OVERRIDING SYSTEM VALUE
            VALUES (41, 'alpha', '["item",{"count":2}]'::jsonb, ARRAY[1,2], '2026-12-18T01:02:03Z')
        `)
        await db.query(`
            INSERT INTO database_transfer_test.child(id, parent_id, note)
            OVERRIDING SYSTEM VALUE
            VALUES (9, 41, 'north')
        `)

        const transfer = createDatabaseTransfer(db, { schemas: ['database_transfer_test'] })
        const snapshot = await transfer.export()
        await db.query('DELETE FROM database_transfer_test.child')
        await db.query('DELETE FROM database_transfer_test.parent')
        await db.query(
            "INSERT INTO database_transfer_test.parent(name, payload, tags, created_at) VALUES ('stale', '{}'::jsonb, ARRAY[]::integer[], now())"
        )
        const summary = await transfer.import(snapshot)
        expect(summary).toEqual({ tables: 2, rows: 2 })

        const parents = await db.query<{
            id: number
            name: string
            payload: unknown
            tags: unknown
            generated_name: string
        }>('SELECT id, name, payload, tags, generated_name FROM database_transfer_test.parent')
        expect(parents).toHaveLength(1)
        expect(Number(parents[0]?.id)).toBe(41)
        expect(parents[0]?.name).toBe('alpha')
        expect(parents[0]?.payload).toEqual(['item', { count: 2 }])
        expect(parents[0]?.tags).toEqual([1, 2])
        expect(parents[0]?.generated_name).toBe('alpha-generated')
        const children = await db.query<{ id: number; parent_id: number; note: string }>(
            'SELECT id, parent_id, note FROM database_transfer_test.child'
        )
        expect(children).toHaveLength(1)
        expect(Number(children[0]?.id)).toBe(9)
        expect(Number(children[0]?.parent_id)).toBe(41)

        const next = await db.query<{ id: number }>(
            "INSERT INTO database_transfer_test.parent(name, payload, tags, created_at) VALUES ('next', '{}'::jsonb, ARRAY[]::integer[], now()) RETURNING id"
        )
        expect(Number(next[0]?.id)).toBe(42)
    } finally {
        try {
            await db.query('DROP SCHEMA IF EXISTS database_transfer_test CASCADE')
        } finally {
            await db.close()
        }
    }
})
