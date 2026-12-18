import { decodeDatabaseValue, encodeDatabaseValue } from './codec.ts'
import {
    insertSql,
    orderTables,
    parameterBatchSize,
    quoteIdentifier,
    quoteString,
    quoteTable,
    tableKey,
    toQueryValue,
    type QueryDatabase,
    type TableColumn,
    type TableDefinition
} from './sql.ts'
import type { DatabaseTransferDialectAdapter } from './adapter.ts'
import type {
    DatabaseTransferDocument,
    DatabaseTransferSummary,
    DatabaseTransferValue
} from '../shared/index.ts'

interface PostgresTableRow {
    readonly schema_name: string
    readonly table_name: string
}

interface PostgresColumnRow {
    readonly schema_name: string
    readonly table_name: string
    readonly column_name: string
    readonly column_type: string
    readonly identity_kind: string | null
    readonly sequence_name: string | null
}

interface PostgresForeignKeyRow {
    readonly child_schema: string
    readonly child_table: string
    readonly parent_schema: string
    readonly parent_table: string
}

interface PostgresMaximumRow {
    readonly value: string | number | bigint | null
}

function schemaFilter(schemas: readonly string[]): string {
    return schemas.map(quoteString).join(', ')
}

function tablePredicate(schemas: readonly string[]): string {
    return [
        'c.relkind IN (\'r\', \'p\')',
        'NOT c.relispartition',
        `n.nspname IN (${schemaFilter(schemas)})`,
        `NOT EXISTS (
            SELECT 1
            FROM pg_depend d
            WHERE d.classid = 'pg_class'::regclass
              AND d.objid = c.oid
              AND d.deptype = 'e'
        )`
    ].join(' AND ')
}

async function inspectPostgres(
    database: QueryDatabase,
    schemas: readonly string[]
): Promise<TableDefinition[]> {
    const predicate = tablePredicate(schemas)
    const tableRows = await database.query<PostgresTableRow>(
        `SELECT n.nspname AS schema_name, c.relname AS table_name
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE ${predicate}
         ORDER BY n.nspname, c.relname`
    )
    const columnRows = await database.query<PostgresColumnRow>(
        `SELECT n.nspname AS schema_name,
                c.relname AS table_name,
                a.attname AS column_name,
                format_type(a.atttypid, a.atttypmod) AS column_type,
                a.attidentity AS identity_kind,
                pg_get_serial_sequence(
                    format('%I.%I', n.nspname, c.relname),
                    a.attname
                ) AS sequence_name
         FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE ${predicate}
           AND a.attnum > 0
           AND NOT a.attisdropped
           AND a.attgenerated = ''
         ORDER BY n.nspname, c.relname, a.attnum`
    )
    const foreignRows = await database.query<PostgresForeignKeyRow>(
        `SELECT cn.nspname AS child_schema,
                cc.relname AS child_table,
                pn.nspname AS parent_schema,
                pc.relname AS parent_table
         FROM pg_constraint con
         JOIN pg_class cc ON cc.oid = con.conrelid
         JOIN pg_namespace cn ON cn.oid = cc.relnamespace
         JOIN pg_class pc ON pc.oid = con.confrelid
         JOIN pg_namespace pn ON pn.oid = pc.relnamespace
         WHERE con.contype = 'f'
           AND cn.nspname IN (${schemaFilter(schemas)})`
    )
    const tableKeys = new Set(
        tableRows.map((row) => tableKey(row.schema_name, row.table_name))
    )
    const columnsByTable = new Map<string, TableColumn[]>()
    for (const row of columnRows) {
        const key = tableKey(row.schema_name, row.table_name)
        if (!tableKeys.has(key)) {
            continue
        }
        const columns = columnsByTable.get(key) ?? []
        columns.push({
            name: row.column_name,
            type: row.column_type,
            identity: Boolean(row.identity_kind),
            sequenceName: row.sequence_name ?? undefined
        })
        columnsByTable.set(key, columns)
    }
    const dependenciesByTable = new Map<string, Set<string>>()
    for (const row of foreignRows) {
        const childKey = tableKey(row.child_schema, row.child_table)
        const parentKey = tableKey(row.parent_schema, row.parent_table)
        if (!tableKeys.has(childKey) || !tableKeys.has(parentKey) || childKey === parentKey) {
            continue
        }
        const dependencies = dependenciesByTable.get(childKey) ?? new Set<string>()
        dependencies.add(parentKey)
        dependenciesByTable.set(childKey, dependencies)
    }
    return tableRows.map((row) => {
        const key = tableKey(row.schema_name, row.table_name)
        return {
            schema: row.schema_name,
            name: row.table_name,
            columns: columnsByTable.get(key) ?? [],
            dependencies: [...(dependenciesByTable.get(key) ?? [])].sort()
        }
    })
}

async function readPostgresRows(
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

async function resetPostgresSequence(
    database: QueryDatabase,
    table: TableDefinition,
    column: TableColumn
): Promise<void> {
    if (!column.sequenceName) {
        return
    }
    const maximumRows = await database.query<PostgresMaximumRow>(
        `SELECT MAX(${quoteIdentifier(column.name)}) AS value FROM ${quoteTable(table)}`
    )
    const maximum = maximumRows[0]?.value
    if (maximum === null || maximum === undefined) {
        return
    }
    await database.query(
        'SELECT setval(?::regclass, ?, true)',
        [column.sequenceName, String(maximum)]
    )
}

async function insertPostgresRows(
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
    const overrideIdentity = table.columns.some((column) => column.identity)
    const batchSize = parameterBatchSize(table.columns.length, 60_000)
    for (let offset = 0; offset < snapshotTable.rows.length; offset += batchSize) {
        const batch = snapshotTable.rows.slice(offset, offset + batchSize)
        const values = batch.flatMap((row) =>
            row.map((value, index) =>
                toQueryValue(
                    decodeDatabaseValue(
                        value,
                        `${table.schema}.${table.name}.${table.columns[index]?.name ?? index}`
                    ),
                    'postgres',
                    table.columns[index]?.type ?? ''
                )
            )
        )
        await database.query(insertSql(table, batch.length, overrideIdentity), values)
    }
    return snapshotTable.rows.length
}

async function replacePostgres(
    database: QueryDatabase,
    document: DatabaseTransferDocument,
    targetTables: readonly TableDefinition[]
): Promise<DatabaseTransferSummary> {
    if (targetTables.length > 0) {
        const tableList = targetTables.map(quoteTable).join(', ')
        await database.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY`)
    }
    const ordered = orderTables(targetTables)
    let rows = 0
    for (const table of ordered) {
        rows += await insertPostgresRows(database, table, document)
    }
    for (const table of ordered) {
        for (const column of table.columns) {
            await resetPostgresSequence(database, table, column)
        }
    }
    return { tables: targetTables.length, rows }
}

/** PostgreSQL 适配器；只导出当前 schema 中可查询的普通表与分区根表。 */
export const postgresTransferAdapter: DatabaseTransferDialectAdapter = {
    inspect: inspectPostgres,
    prepareRead: async (database) => {
        await database.query(
            'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'
        )
    },
    readRows: readPostgresRows,
    replace: replacePostgres
}
