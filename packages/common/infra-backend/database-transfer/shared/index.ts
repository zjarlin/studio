/** 当前数据库快照支持的后端方言。 */
export type DatabaseDialect = 'postgres' | 'sqlite'

/** 快照格式标识，导入时用于拒绝任意 JSON。 */
export const DATABASE_TRANSFER_FORMAT = 'zjarlin.database-transfer'
/** 快照结构版本；结构不兼容变更必须递增。 */
export const DATABASE_TRANSFER_VERSION = 1
/** 单次导出的默认上限，与工程管理器的下载上限保持一致。 */
export const DEFAULT_DATABASE_TRANSFER_MAX_BYTES = 32 * 1024 * 1024
/** 单次导出默认允许的表数量上限。 */
export const DEFAULT_DATABASE_TRANSFER_MAX_TABLES = 500
/** 单次导出默认允许的数据行总量上限。 */
export const DEFAULT_DATABASE_TRANSFER_MAX_ROWS = 1_000_000

/** JSON 单元格原值，只有被标记为 json 时才与数据库类型对象区分。 */
export type DatabaseTransferJson =
    | null
    | boolean
    | number
    | string
    | readonly DatabaseTransferJson[]
    | { readonly [key: string]: DatabaseTransferJson }

/** 为避免 JSON 丢失类型而使用的显式编码值。 */
export type DatabaseTransferTaggedValue =
    | { readonly $databaseTransferType: 'bigint'; readonly value: string }
    | { readonly $databaseTransferType: 'bytes'; readonly value: string }
    | { readonly $databaseTransferType: 'date'; readonly value: string }
    | { readonly $databaseTransferType: 'number'; readonly value: string }
    | { readonly $databaseTransferType: 'json'; readonly value: DatabaseTransferJson }

/** 可写入快照的单元格值；普通对象必须先包装为 json 标记。 */
export type DatabaseTransferValue =
    | null
    | boolean
    | number
    | string
    | DatabaseTransferTaggedValue

/** 一张表的结构列名与全部数据行。 */
export interface DatabaseTransferTable {
    readonly schema: string
    readonly name: string
    readonly columns: readonly string[]
    readonly rows: readonly (readonly DatabaseTransferValue[])[]
}

/** 与具体驱动解耦、可落盘和再次读取的数据库快照。 */
export interface DatabaseTransferDocument {
    readonly format: typeof DATABASE_TRANSFER_FORMAT
    readonly version: typeof DATABASE_TRANSFER_VERSION
    readonly dialect: DatabaseDialect
    readonly exportedAt: string
    readonly tables: readonly DatabaseTransferTable[]
}

/** 快照导出范围与资源上限。 */
export interface DatabaseTransferOptions {
    /** PostgreSQL 需要导出的 schema；SQLite 固定只处理 main。 */
    readonly schemas?: readonly string[]
    readonly maxBytes?: number
    readonly maxTables?: number
    readonly maxRows?: number
}

/** 一次成功导入后的数据摘要。 */
export interface DatabaseTransferSummary {
    readonly tables: number
    readonly rows: number
}

/** 调用方只依赖这份语义接口，不感知 pg 或 SQLite 的 SQL 差异。 */
export interface DatabaseTransfer {
    export(): Promise<DatabaseTransferDocument>
    import(document: DatabaseTransferDocument): Promise<DatabaseTransferSummary>
}
