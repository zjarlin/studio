import { describe, expect, test } from 'bun:test'
import {
    createDatabaseTransfer,
    type TransferDatabase
} from '../backend/index.ts'

interface Call {
    readonly sql: string
    readonly values: readonly unknown[]
}

function createFakePostgres(): TransferDatabase & { calls: Call[] } {
    const calls: Call[] = []
    const query = async <T>(sql: string, values: readonly (string | number | Uint8Array | null)[] = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim()
        calls.push({ sql: normalized, values })
        if (normalized.startsWith('SET TRANSACTION')) {
            return [] as T[]
        }
        if (normalized.includes('format_type(')) {
            return [
                {
                    schema_name: 'public',
                    table_name: 'parent',
                    column_name: 'id',
                    column_type: 'bigint',
                    identity_kind: 'a',
                    sequence_name: 'public.parent_id_seq'
                },
                {
                    schema_name: 'public',
                    table_name: 'parent',
                    column_name: 'name',
                    column_type: 'text',
                    identity_kind: '',
                    sequence_name: null
                },
                {
                    schema_name: 'public',
                    table_name: 'parent',
                    column_name: 'payload',
                    column_type: 'jsonb',
                    identity_kind: '',
                    sequence_name: null
                },
                {
                    schema_name: 'public',
                    table_name: 'child',
                    column_name: 'id',
                    column_type: 'bigint',
                    identity_kind: 'a',
                    sequence_name: 'public.child_id_seq'
                },
                {
                    schema_name: 'public',
                    table_name: 'child',
                    column_name: 'parent_id',
                    column_type: 'bigint',
                    identity_kind: '',
                    sequence_name: null
                }
            ] as T[]
        }
        if (normalized.includes('FROM pg_constraint')) {
            return [{
                child_schema: 'public',
                child_table: 'child',
                parent_schema: 'public',
                parent_table: 'parent'
            }] as T[]
        }
        if (normalized.includes('FROM pg_class c') && normalized.includes('JOIN pg_namespace')) {
            return [
                { schema_name: 'public', table_name: 'child' },
                { schema_name: 'public', table_name: 'parent' }
            ] as T[]
        }
        if (normalized.includes('FROM "public"."child"') && normalized.startsWith('SELECT "id" AS')) {
            return [{ v0: '41', v1: '7' }] as T[]
        }
        if (normalized.includes('FROM "public"."parent"') && normalized.startsWith('SELECT "id" AS')) {
            return [{ v0: '7', v1: 'alpha', v2: ['item', { count: 2 }] }] as T[]
        }
        if (normalized.startsWith('SELECT MAX("id") AS value FROM "public"."parent"')) {
            return [{ value: '7' }] as T[]
        }
        if (normalized.startsWith('SELECT MAX("id") AS value FROM "public"."child"')) {
            return [{ value: '41' }] as T[]
        }
        return [] as T[]
    }
    return {
        dialect: 'postgres',
        calls,
        query,
        async transaction<T>(operation: (database: TransferDatabase) => Promise<T>): Promise<T> {
            return operation(this)
        }
    }
}

describe('PostgreSQL 数据库导出导入', () => {
    test('导出采用只读可重复读，恢复按父表到子表顺序写入并重置 identity 序列', async () => {
        const database = createFakePostgres()
        const transfer = createDatabaseTransfer(database, { schemas: ['public'] })
        const snapshot = await transfer.export()
        expect(snapshot.dialect).toBe('postgres')
        expect(database.calls.some((call) => call.sql.startsWith('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))).toBeTrue()

        database.calls.length = 0
        const summary = await transfer.import(snapshot)
        expect(summary).toEqual({ tables: 2, rows: 2 })
        const writes = database.calls
        const truncate = writes.find((call) => call.sql.startsWith('TRUNCATE TABLE'))
        expect(truncate?.sql).toContain('"public"."child"')
        expect(truncate?.sql).toContain('"public"."parent"')

        const inserts = writes
            .filter((call) => call.sql.startsWith('INSERT INTO'))
            .map((call) => call.sql.match(/INSERT INTO ("public"\."[a-z]+")/)?.[1])
        expect(inserts).toEqual(['"public"."parent"', '"public"."child"'])
        const parentInsert = writes.find((call) => call.sql.startsWith('INSERT INTO "public"."parent"'))
        expect(parentInsert?.sql).toContain('OVERRIDING SYSTEM VALUE')
        expect(parentInsert?.values).toContain('["item",{"count":2}]')
        const setvals = writes.filter((call) => call.sql.startsWith('SELECT setval('))
        expect(setvals.map((call) => call.values)).toEqual([
            ['public.parent_id_seq', '7'],
            ['public.child_id_seq', '41']
        ])
    })

    test('默认只导出 public schema', async () => {
        const database = createFakePostgres()
        await createDatabaseTransfer(database).export()
        const tableCall = database.calls.find((call) => call.sql.includes('FROM pg_class c'))
        expect(tableCall?.sql).toContain("'public'")
    })
})
