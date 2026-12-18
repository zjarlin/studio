import { DatabaseTransferError } from './errors.ts'
import {
    assertDatabaseTransferDocument,
    serializeDatabaseTransfer,
    type DatabaseTransferLimits
} from './document.ts'
import { postgresTransferAdapter } from './postgres.ts'
import { sqliteTransferAdapter } from './sqlite.ts'
import { tableKey, type QueryDatabase, type TableDefinition } from './sql.ts'
import type { DatabaseTransferDialectAdapter } from './adapter.ts'
import {
    DATABASE_TRANSFER_FORMAT,
    DATABASE_TRANSFER_VERSION,
    DEFAULT_DATABASE_TRANSFER_MAX_BYTES,
    DEFAULT_DATABASE_TRANSFER_MAX_ROWS,
    DEFAULT_DATABASE_TRANSFER_MAX_TABLES,
    type DatabaseDialect,
    type DatabaseTransfer,
    type DatabaseTransferDocument,
    type DatabaseTransferOptions,
    type DatabaseTransferSummary
} from '../shared/index.ts'

export interface TransferDatabase extends QueryDatabase {
    readonly dialect: DatabaseDialect
    transaction<T>(operation: (database: QueryDatabase) => Promise<T>): Promise<T>
}

interface ResolvedOptions extends DatabaseTransferLimits {
    readonly schemas: readonly string[]
}

function positiveInteger(value: number, name: string): number {
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new DatabaseTransferError('invalid-options', `${name} 必须是正整数`)
    }
    return value
}

function normalizeSchemas(
    dialect: DatabaseDialect,
    schemas: readonly string[] | undefined
): readonly string[] {
    const values = schemas ?? (dialect === 'postgres' ? ['public'] : ['main'])
    const normalized = [...new Set(values.map((value) => value.trim()))]
    if (normalized.length === 0 || normalized.some((value) => value.length === 0 || value.includes('\u0000'))) {
        throw new DatabaseTransferError('invalid-options', 'schemas 必须包含非空 schema 名称')
    }
    if (dialect === 'sqlite') {
        return ['main']
    }
    return normalized
}

function resolveOptions(
    dialect: DatabaseDialect,
    options: DatabaseTransferOptions
): ResolvedOptions {
    return {
        schemas: normalizeSchemas(dialect, options.schemas),
        maxBytes: positiveInteger(
            options.maxBytes ?? DEFAULT_DATABASE_TRANSFER_MAX_BYTES,
            'maxBytes'
        ),
        maxTables: positiveInteger(
            options.maxTables ?? DEFAULT_DATABASE_TRANSFER_MAX_TABLES,
            'maxTables'
        ),
        maxRows: positiveInteger(
            options.maxRows ?? DEFAULT_DATABASE_TRANSFER_MAX_ROWS,
            'maxRows'
        )
    }
}

function adapterOf(dialect: DatabaseDialect): DatabaseTransferDialectAdapter {
    if (dialect === 'postgres') {
        return postgresTransferAdapter
    }
    if (dialect === 'sqlite') {
        return sqliteTransferAdapter
    }
    throw new DatabaseTransferError('unsupported-dialect', `不支持的数据库方言：${String(dialect)}`)
}

function assertCompatibleSnapshot(
    document: DatabaseTransferDocument,
    targetTables: readonly TableDefinition[]
): void {
    const targetByKey = new Map(
        targetTables.map((table) => [tableKey(table.schema, table.name), table])
    )
    if (document.tables.length !== targetTables.length) {
        throw new DatabaseTransferError(
            'schema-mismatch',
            `快照包含 ${document.tables.length} 张表，当前数据库包含 ${targetTables.length} 张表`
        )
    }
    for (const snapshotTable of document.tables) {
        const key = tableKey(snapshotTable.schema, snapshotTable.name)
        const target = targetByKey.get(key)
        if (!target) {
            throw new DatabaseTransferError(
                'schema-mismatch',
                `当前数据库缺少表 ${snapshotTable.schema}.${snapshotTable.name}`
            )
        }
        const expectedColumns = snapshotTable.columns.join('\u0000')
        const targetColumns = target.columns.map((column) => column.name).join('\u0000')
        if (expectedColumns !== targetColumns) {
            throw new DatabaseTransferError(
                'schema-mismatch',
                `表 ${snapshotTable.schema}.${snapshotTable.name} 的列与快照不一致`
            )
        }
    }
}

async function exportSnapshot(
    database: QueryDatabase,
    adapter: DatabaseTransferDialectAdapter,
    dialect: DatabaseDialect,
    options: ResolvedOptions
): Promise<DatabaseTransferDocument> {
    await adapter.prepareRead(database)
    const definitions = await adapter.inspect(database, options.schemas)
    if (definitions.length > options.maxTables) {
        throw new DatabaseTransferError(
            'limit-exceeded',
            `数据库包含 ${definitions.length} 张表，超过 ${options.maxTables} 张表上限`
        )
    }
    let remainingRows = options.maxRows
    const tables: Array<DatabaseTransferDocument['tables'][number]> = []
    for (const table of definitions) {
        const rows = await adapter.readRows(database, table, remainingRows)
        if (rows.length > remainingRows) {
            throw new DatabaseTransferError(
                'limit-exceeded',
                `数据库快照超过 ${options.maxRows} 行数据的上限`
            )
        }
        remainingRows -= rows.length
        tables.push({
            schema: table.schema,
            name: table.name,
            columns: table.columns.map((column) => column.name),
            rows
        })
    }
    const document: DatabaseTransferDocument = {
        format: DATABASE_TRANSFER_FORMAT,
        version: DATABASE_TRANSFER_VERSION,
        dialect,
        exportedAt: new Date().toISOString(),
        tables
    }
    serializeDatabaseTransfer(document, options)
    return document
}

async function importSnapshot(
    database: QueryDatabase,
    adapter: DatabaseTransferDialectAdapter,
    document: DatabaseTransferDocument,
    options: ResolvedOptions
): Promise<DatabaseTransferSummary> {
    const targetTables = await adapter.inspect(database, options.schemas)
    assertCompatibleSnapshot(document, targetTables)
    return adapter.replace(database, document, targetTables)
}

/** 创建由宿主数据库连接驱动的统一导入导出服务。 */
export function createDatabaseTransfer(
    database: TransferDatabase,
    options: DatabaseTransferOptions = {}
): DatabaseTransfer {
    const dialect = database.dialect
    const adapter = adapterOf(dialect)
    const resolved = resolveOptions(dialect, options)
    return {
        async export() {
            return database.transaction((session) =>
                exportSnapshot(session, adapter, dialect, resolved)
            )
        },
        async import(input) {
            assertDatabaseTransferDocument(input, resolved)
            if (input.dialect !== dialect) {
                throw new DatabaseTransferError(
                    'dialect-mismatch',
                    `快照方言为 ${input.dialect}，当前数据库方言为 ${dialect}`
                )
            }
            return database.transaction((session) =>
                importSnapshot(session, adapter, input, resolved)
            )
        }
    }
}
