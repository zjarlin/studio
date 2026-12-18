import { decodeDatabaseValue, encodeDatabaseValue } from './codec.ts'
import {
    insertSql,
    parameterBatchSize,
    quoteIdentifier,
    quoteTable,
    tableKey,
    toQueryValue,
    type QueryDatabase,
    type TableDefinition
} from './sql.ts'
import type { DatabaseTransferDialectAdapter } from './adapter.ts'
import type {
    DatabaseTransferDocument,
    DatabaseTransferSummary,
    DatabaseTransferValue
} from '../shared/index.ts'

interface SqliteTableRow {
    readonly name: string
}

interface SqliteColumnRow {
    readonly name: string
    readonly type: string | null
    readonly hidden: number
}

interface SqliteForeignKeyRow {
    readonly table: string
}

function sqliteTableList(): string[] {
    return [
        'SELECT name',
        'FROM pragma_table_list',
        "WHERE schema = 'main' AND type = 'table'",
        "AND name NOT LIKE 'sqlite_%'",
        'ORDER BY name'
    ]
}

function sqliteColumns(rows: readonly SqliteColumnRow[]): TableDefinition['columns'] {
    return rows
        .filter((column) => column.hidden === 0)
        .map((column) => ({ name: column.name, type: column.type ?? '' }))
}

function sqliteDependencies(rows: readonly SqliteForeignKeyRow[], parent: string): string[] {
    return [...new Set(rows.map((row) => tableKey('main', row.table)))]
        .filter((key) => key !== tableKey('main', parent))
        .sort()
}

async function inspectSqlite(database: QueryDatabase): Promise<TableDefinition[]> {
    const tableRows = await database.query<SqliteTableRow>(sqliteTableList().join(' '))
    const tables: TableDefinition[] = []
    for (const tableRow of tableRows) {
        const columnRows = await database.query<SqliteColumnRow>(
            `PRAGMA table_xinfo(${quoteIdentifier(tableRow.name)})`
        )
        const foreignRows = await database.query<SqliteForeignKeyRow>(
            `PRAGMA foreign_key_list(${quoteIdentifier(tableRow.name)})`
        )
        tables.push({
            schema: 'main',
            name: tableRow.name,
            columns: sqliteColumns(columnRows),
            dependencies: sqliteDependencies(foreignRows, tableRow.name)
        })
    }
    return tables
}

async function readSqliteRows(
    database: QueryDatabase,
    table: TableDefinition,
    maximumRows: number
): Promise<DatabaseTransferValue[][]> {
    const columns = table.columns.map((column) => column.name)
    const aliases = columns.map((_, index) => `v${index}`)
    const selectList = columns
        .map((column, index) => `${quoteIdentifier(column)} AS ${quoteIdentifier(aliases[index] ?? '')}`)
        .join(', ')
    const rows = await database.query<Record<string, unknown>>(
        `SELECT ${selectList} FROM ${quoteTable(table)} LIMIT ${maximumRows + 1}`
    )
    return rows.map((row, rowIndex) =>
        aliases.map((alias, columnIndex) =>
            encodeDatabaseValue(
                row[alias],
                `${table.schema}.${table.name}[${rowIndex}].${columns[columnIndex] ?? ''}`
            )
        )
    )
}

async function clearSqliteTables(
    database: QueryDatabase,
    tables: readonly TableDefinition[]
): Promise<void> {
    await database.query('PRAGMA defer_foreign_keys = ON')
    for (const table of tables) {
        await database.query(`DELETE FROM ${quoteTable(table)}`)
    }
    const sequences = await database.query<SqliteTableRow>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'"
    )
    if (sequences.length > 0) {
        await database.query('DELETE FROM sqlite_sequence')
    }
}

async function insertSqliteRows(
    database: QueryDatabase,
    table: TableDefinition,
    document: DatabaseTransferDocument
): Promise<number> {
    const snapshotTable = document.tables.find(
        (candidate) => tableKey(candidate.schema, candidate.name) === tableKey(table.schema, table.name)
    )
    if (!snapshotTable || snapshotTable.rows.length === 0) {
        return 0
    }
    const batchSize = parameterBatchSize(table.columns.length, 900)
    for (let offset = 0; offset < snapshotTable.rows.length; offset += batchSize) {
        const batch = snapshotTable.rows.slice(offset, offset + batchSize)
        const values = batch.flatMap((row) =>
            row.map((value, index) =>
                toQueryValue(
                    decodeDatabaseValue(
                        value,
                        `${table.schema}.${table.name}.${table.columns[index]?.name ?? index}`
                    ),
                    'sqlite',
                    table.columns[index]?.type ?? ''
                )
            )
        )
        await database.query(insertSql(table, batch.length), values)
    }
    return snapshotTable.rows.length
}

async function replaceSqlite(
    database: QueryDatabase,
    document: DatabaseTransferDocument,
    targetTables: readonly TableDefinition[]
): Promise<DatabaseTransferSummary> {
    await clearSqliteTables(database, targetTables)
    let rows = 0
    for (const table of targetTables) {
        rows += await insertSqliteRows(database, table, document)
    }
    return { tables: targetTables.length, rows }
}

/** SQLite 适配器；隐藏列与生成列不会进入快照或 INSERT。 */
export const sqliteTransferAdapter: DatabaseTransferDialectAdapter = {
    inspect: inspectSqlite,
    prepareRead: async () => undefined,
    readRows: readSqliteRows,
    replace: replaceSqlite
}
