import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import {
    createDatabaseTransfer,
    serializeDatabaseTransfer,
    parseDatabaseTransfer,
    type TransferDatabase
} from '../backend/index.ts'

const databases: Database[] = []

function openSqlite(): Database {
    const database = new Database(':memory:')
    database.exec('PRAGMA foreign_keys = ON')
    databases.push(database)
    return database
}

function transferDatabase(raw: Database): TransferDatabase {
    const query = async <T>(sql: string, values: readonly (string | number | Uint8Array | null)[] = []) => {
        const statement = raw.query(sql)
        if (statement.columnNames.length === 0) {
            statement.run(...values)
            return [] as T[]
        }
        return statement.all(...values) as T[]
    }
    return {
        dialect: 'sqlite',
        query,
        async transaction<T>(operation: (database: typeof this) => Promise<T>): Promise<T> {
            raw.exec('BEGIN IMMEDIATE')
            try {
                const result = await operation(this)
                raw.exec('COMMIT')
                return result
            } catch (cause) {
                raw.exec('ROLLBACK')
                throw cause
            }
        }
    }
}

function createSchema(raw: Database): void {
    raw.exec(`
        CREATE TABLE parent (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            active BOOLEAN,
            payload JSON,
            data BLOB,
            generated_name TEXT GENERATED ALWAYS AS (name || '-generated') STORED
        );
        CREATE TABLE child (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            parent_id INTEGER NOT NULL REFERENCES parent(id) ON DELETE CASCADE,
            note TEXT
        );
    `)
}

function seed(raw: Database): void {
    raw.query('INSERT INTO parent(id,name,active,payload,data) VALUES(?,?,?,?,?)').run(
        7,
        'alpha',
        1,
        '{"items":[1,2]}',
        new Uint8Array([1, 2, 3])
    )
    raw.query('INSERT INTO child(id,parent_id,note) VALUES(?,?,?)').run(9, 7, 'north')
}

afterEach(() => {
    while (databases.length > 0) {
        databases.pop()?.close()
    }
})

describe('SQLite 数据库导出导入', () => {
    test('完整导出并在另一数据库恢复，生成列不参与写入且自增序列继续前进', async () => {
        const source = openSqlite()
        createSchema(source)
        seed(source)
        const exported = await createDatabaseTransfer(transferDatabase(source)).export()
        expect(exported.dialect).toBe('sqlite')
        expect(exported.tables.map((table) => table.name)).toEqual(['child', 'parent'])
        const parent = exported.tables.find((table) => table.name === 'parent')
        expect(parent?.columns).toEqual(['id', 'name', 'active', 'payload', 'data'])

        const text = serializeDatabaseTransfer(exported)
        const parsed = parseDatabaseTransfer(text)
        const target = openSqlite()
        createSchema(target)
        target.query('INSERT INTO parent(id,name) VALUES(99,?)').run('old')
        const summary = await createDatabaseTransfer(transferDatabase(target)).import(parsed)
        expect(summary).toEqual({ tables: 2, rows: 2 })

        const parents = target.query<{
            id: number
            name: string
            active: number
            payload: string
            data: Uint8Array
            generated_name: string
        }, []>('SELECT id,name,active,payload,data,generated_name FROM parent').all()
        expect(parents).toHaveLength(1)
        expect(parents[0]).toMatchObject({
            id: 7,
            name: 'alpha',
            active: 1,
            payload: '{"items":[1,2]}',
            generated_name: 'alpha-generated'
        })
        const bytes = parents[0]?.data
        if (!bytes) {
            throw new Error('恢复后的父表缺少二进制列')
        }
        expect([...bytes]).toEqual([1, 2, 3])
        expect(target.query('SELECT parent_id,note FROM child').all()).toEqual([
            { parent_id: 7, note: 'north' }
        ])

        target.query('INSERT INTO parent(name) VALUES(?)').run('next')
        const next = target.query('SELECT id FROM parent WHERE name = ?').get('next') as { id: number }
        expect(next.id).toBe(8)
    })

    test('超过行数上限时拒绝导出', async () => {
        const source = openSqlite()
        createSchema(source)
        seed(source)
        const transfer = createDatabaseTransfer(transferDatabase(source), { maxRows: 1 })
        await expect(transfer.export()).rejects.toThrow('1 行数据')
    })

    test('表结构变化时拒绝恢复', async () => {
        const source = openSqlite()
        createSchema(source)
        seed(source)
        const snapshot = await createDatabaseTransfer(transferDatabase(source)).export()

        const target = openSqlite()
        createSchema(target)
        target.exec('ALTER TABLE parent ADD COLUMN extra TEXT')
        const importSnapshot = createDatabaseTransfer(transferDatabase(target)).import(snapshot)
        await expect(importSnapshot).rejects.toMatchObject({ code: 'schema-mismatch' })
    })

    test('方言不一致时拒绝恢复且不开启写事务', async () => {
        const source = openSqlite()
        createSchema(source)
        const snapshot = {
            ...(await createDatabaseTransfer(transferDatabase(source)).export()),
            dialect: 'postgres' as const
        }
        const target = openSqlite()
        createSchema(target)
        const transfer = createDatabaseTransfer(transferDatabase(target))
        await expect(transfer.import(snapshot)).rejects.toMatchObject({ code: 'dialect-mismatch' })
    })
})
