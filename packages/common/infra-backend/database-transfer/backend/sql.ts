import { DatabaseTransferError } from './errors.ts'
import type { DecodedDatabaseValue } from './codec.ts'
import type { DatabaseDialect } from '../shared/index.ts'

export type QueryValue = string | number | Uint8Array | null

/** 与宿主 Database 端口一致的最小查询能力，占位符统一使用 `?`。 */
export interface QueryDatabase {
    query<T>(sql: string, values?: readonly QueryValue[]): Promise<T[]>
}

export interface TableColumn {
    readonly name: string
    readonly type: string
    readonly identity?: boolean
    readonly sequenceName?: string
}

export interface TableDefinition {
    readonly schema: string
    readonly name: string
    readonly columns: readonly TableColumn[]
    readonly dependencies: readonly string[]
}

export function tableKey(schema: string, name: string): string {
    return `${schema}\u0000${name}`
}

export function displayTable(table: { schema: string; name: string }): string {
    return `${table.schema}.${table.name}`
}

export function quoteIdentifier(value: string): string {
    if (!value.includes('\u0000')) {
        return `"${value.replaceAll('"', '""')}"`
    }
    throw new DatabaseTransferError('invalid-document', '数据库标识不能包含空字符')
}

export function quoteString(value: string): string {
    return `'${value.replaceAll("'", "''")}'`
}

export function quoteTable(table: { schema: string; name: string }): string {
    return `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`
}

export function quoteColumnList(columns: readonly string[]): string {
    return columns.map(quoteIdentifier).join(',')
}

/** 把父表排在子表之前的稳定拓扑顺序；循环外键会显式失败。 */
export function orderTables(tables: readonly TableDefinition[]): TableDefinition[] {
    const byKey = new Map(tables.map((table) => [tableKey(table.schema, table.name), table]))
    const indegree = new Map<string, number>()
    const children = new Map<string, string[]>()
    for (const table of tables) {
        const key = tableKey(table.schema, table.name)
        indegree.set(key, 0)
        children.set(key, [])
    }
    for (const table of tables) {
        const childKey = tableKey(table.schema, table.name)
        const dependencies = new Set(table.dependencies)
        dependencies.delete(childKey)
        for (const parentKey of dependencies) {
            if (!byKey.has(parentKey)) {
                continue
            }
            indegree.set(childKey, (indegree.get(childKey) ?? 0) + 1)
            children.get(parentKey)?.push(childKey)
        }
    }
    const ready = [...indegree.entries()]
        .filter(([, count]) => count === 0)
        .map(([key]) => key)
        .sort()
    const ordered: TableDefinition[] = []
    while (ready.length > 0) {
        const key = ready.shift()
        if (key === undefined) {
            break
        }
        const table = byKey.get(key)
        if (table) {
            ordered.push(table)
        }
        for (const childKey of children.get(key) ?? []) {
            const next = (indegree.get(childKey) ?? 0) - 1
            indegree.set(childKey, next)
            if (next === 0) {
                ready.push(childKey)
                ready.sort()
            }
        }
    }
    if (ordered.length !== tables.length) {
        const cycle = [...indegree.entries()]
            .filter(([, count]) => count > 0)
            .map(([key]) => key.replace('\u0000', '.'))
        throw new DatabaseTransferError(
            'dependency-cycle',
            `表之间存在无法排序的外键循环：${cycle.join(', ')}`
        )
    }
    return ordered
}

function postgresArrayLiteral(value: DecodedDatabaseValue, elementType: string): string {
    if (value === null) {
        return 'NULL'
    }
    if (Array.isArray(value)) {
        return `{${value.map((item) => postgresArrayLiteral(item, elementType)).join(',')}}`
    }
    if (value instanceof Uint8Array) {
        throw new DatabaseTransferError('unsupported-value', '暂不支持 bytea 数组恢复')
    }
    if (typeof value === 'boolean') {
        return value ? 't' : 'f'
    }
    if (typeof value === 'bigint' || typeof value === 'number') {
        return String(value)
    }
    let text: string
    if (value instanceof Date) {
        text = value.toISOString()
    } else if (typeof value === 'string') {
        text = value
    } else if (elementType.toLowerCase().replace(/\[\]$/, '') === 'json' || elementType.toLowerCase().replace(/\[\]$/, '') === 'jsonb') {
        text = JSON.stringify(value)
    } else {
        throw new DatabaseTransferError('unsupported-value', `无法绑定 ${elementType} 数组元素`)
    }
    return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

function toPostgresValue(value: DecodedDatabaseValue, columnType: string): QueryValue {
    if (value === null || typeof value === 'string' || value instanceof Uint8Array) {
        return value
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            return String(value)
        }
        return value
    }
    if (typeof value === 'bigint') {
        return value.toString()
    }
    if (value instanceof Date) {
        return value.toISOString()
    }
    if (typeof value === 'boolean') {
        return value ? 'true' : 'false'
    }
    const normalizedType = columnType.toLowerCase()
    if (Array.isArray(value) || normalizedType.endsWith('[]')) {
        return postgresArrayLiteral(value, columnType)
    }
    if (normalizedType === 'json' || normalizedType === 'jsonb') {
        return JSON.stringify(value)
    }
    throw new DatabaseTransferError(
        'unsupported-value',
        `列类型 ${columnType} 不接受对象值，无法安全恢复`
    )
}

function toSqliteValue(value: DecodedDatabaseValue): QueryValue {
    if (value === null || typeof value === 'string' || typeof value === 'number') {
        return value
    }
    if (value instanceof Uint8Array) {
        return value
    }
    if (typeof value === 'bigint') {
        return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString()
    }
    if (value instanceof Date) {
        return value.toISOString()
    }
    if (typeof value === 'boolean') {
        return value ? 1 : 0
    }
    return JSON.stringify(value)
}

/** 把解码值转换成宿主 `?` 参数端口能够接受的绑定值。 */
export function toQueryValue(
    value: DecodedDatabaseValue,
    dialect: DatabaseDialect,
    columnType: string
): QueryValue {
    return dialect === 'postgres'
        ? toPostgresValue(value, columnType)
        : toSqliteValue(value)
}

export function parameterBatchSize(columnCount: number, maximum: number): number {
    return Math.max(1, Math.floor(maximum / Math.max(1, columnCount)))
}

/** 分批生成普通 INSERT；PostgreSQL identity 列由调用方追加覆盖子句。 */
export function insertSql(
    table: TableDefinition,
    rowCount: number,
    overrideIdentity = false
): string {
    const columns = quoteColumnList(table.columns.map((column) => column.name))
    const rowPlaceholders = `(${table.columns.map(() => '?').join(',')})`
    const values = Array.from({ length: rowCount }, () => rowPlaceholders).join(', ')
    const override = overrideIdentity ? ' OVERRIDING SYSTEM VALUE' : ''
    return `INSERT INTO ${quoteTable(table)} (${columns})${override} VALUES ${values}`
}
