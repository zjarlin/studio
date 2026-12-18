import { isDatabaseTransferValue } from './codec.ts'
import { DatabaseTransferError } from './errors.ts'
import {
    DATABASE_TRANSFER_FORMAT,
    DATABASE_TRANSFER_VERSION,
    DEFAULT_DATABASE_TRANSFER_MAX_BYTES,
    DEFAULT_DATABASE_TRANSFER_MAX_ROWS,
    DEFAULT_DATABASE_TRANSFER_MAX_TABLES,
    type DatabaseTransferDocument
} from '../shared/index.ts'

export interface DatabaseTransferLimits {
    readonly maxBytes: number
    readonly maxRows: number
    readonly maxTables: number
}

function invalid(message: string): DatabaseTransferError {
    return new DatabaseTransferError('invalid-document', message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function requireString(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length === 0) {
        throw invalid(`${path} 必须是非空字符串`)
    }
    return value
}

/** 验证快照结构、资源上限和表列形状，防止半截数据进入恢复事务。 */
export function assertDatabaseTransferDocument(
    input: unknown,
    limits: DatabaseTransferLimits
): asserts input is DatabaseTransferDocument {
    if (!isRecord(input)) {
        throw invalid('数据库快照必须是对象')
    }
    if (input.format !== DATABASE_TRANSFER_FORMAT) {
        throw invalid('文件不是受支持的数据库快照')
    }
    if (input.version !== DATABASE_TRANSFER_VERSION) {
        throw invalid(`不支持的数据库快照版本：${String(input.version)}`)
    }
    if (input.dialect !== 'postgres' && input.dialect !== 'sqlite') {
        throw invalid('不支持的数据库方言')
    }
    const exportedAt = requireString(input.exportedAt, 'exportedAt')
    if (Number.isNaN(Date.parse(exportedAt))) {
        throw invalid('exportedAt 不是有效时间')
    }
    if (!Array.isArray(input.tables)) {
        throw invalid('tables 必须是数组')
    }
    if (input.tables.length > limits.maxTables) {
        throw new DatabaseTransferError(
            'limit-exceeded',
            `数据库快照超过 ${limits.maxTables} 张表的上限`
        )
    }
    const tableKeys = new Set<string>()
    let totalRows = 0
    for (const [tableIndex, table] of input.tables.entries()) {
        const path = `tables[${tableIndex}]`
        if (!isRecord(table)) {
            throw invalid(`${path} 必须是对象`)
        }
        const schema = requireString(table.schema, `${path}.schema`)
        const name = requireString(table.name, `${path}.name`)
        const tableKey = `${schema}\u0000${name}`
        if (tableKeys.has(tableKey)) {
            throw invalid(`数据库快照包含重复表 ${schema}.${name}`)
        }
        tableKeys.add(tableKey)
        if (!Array.isArray(table.columns) || !Array.isArray(table.rows)) {
            throw invalid(`${path} 缺少 columns 或 rows 数组`)
        }
        if (table.columns.length === 0) {
            throw invalid(`${path}.columns 不能为空`)
        }
        const columnKeys = new Set<string>()
        for (const [columnIndex, column] of table.columns.entries()) {
            const columnName = requireString(column, `${path}.columns[${columnIndex}]`)
            if (columnKeys.has(columnName)) {
                throw invalid(`${path} 包含重复列 ${columnName}`)
            }
            columnKeys.add(columnName)
        }
        for (const [rowIndex, row] of table.rows.entries()) {
            totalRows += 1
            if (totalRows > limits.maxRows) {
                throw new DatabaseTransferError(
                    'limit-exceeded',
                    `数据库快照超过 ${limits.maxRows} 行数据的上限`
                )
            }
            if (!Array.isArray(row) || row.length !== table.columns.length) {
                throw invalid(`${path}.rows[${rowIndex}] 与列数量不一致`)
            }
            if (!row.every(isDatabaseTransferValue)) {
                throw invalid(`${path}.rows[${rowIndex}] 包含无效单元格`)
            }
        }
    }
}

/** 把快照编码为稳定 JSON 文本，并执行字节上限校验。 */
export function serializeDatabaseTransfer(
    document: DatabaseTransferDocument,
    limits: DatabaseTransferLimits = {
        maxBytes: DEFAULT_DATABASE_TRANSFER_MAX_BYTES,
        maxRows: DEFAULT_DATABASE_TRANSFER_MAX_ROWS,
        maxTables: DEFAULT_DATABASE_TRANSFER_MAX_TABLES
    }
): string {
    assertDatabaseTransferDocument(document, limits)
    const text = JSON.stringify(document)
    const bytes = new TextEncoder().encode(text).byteLength
    if (bytes > limits.maxBytes) {
        throw new DatabaseTransferError(
            'limit-exceeded',
            `数据库快照大小 ${bytes} 字节，超过 ${limits.maxBytes} 字节上限`
        )
    }
    return text
}

/** 读取不可信 JSON 文本，完成大小限制和完整结构校验。 */
export function parseDatabaseTransfer(
    input: string | Uint8Array,
    limits: DatabaseTransferLimits = {
        maxBytes: DEFAULT_DATABASE_TRANSFER_MAX_BYTES,
        maxRows: DEFAULT_DATABASE_TRANSFER_MAX_ROWS,
        maxTables: DEFAULT_DATABASE_TRANSFER_MAX_TABLES
    }
): DatabaseTransferDocument {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
    if (bytes.byteLength > limits.maxBytes) {
        throw new DatabaseTransferError(
            'limit-exceeded',
            `数据库快照超过 ${limits.maxBytes} 字节上限`
        )
    }
    if (bytes.byteLength === 0) {
        throw invalid('数据库快照为空')
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(new TextDecoder().decode(bytes))
    } catch (cause) {
        throw new DatabaseTransferError('invalid-document', '数据库快照不是有效 JSON', { cause })
    }
    assertDatabaseTransferDocument(parsed, limits)
    return parsed
}
