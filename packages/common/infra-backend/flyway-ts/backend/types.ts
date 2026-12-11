// 迁移数据库方言。
export type MigrationDatabase = 'postgres' | 'sqlite'

// 迁移文件类别。
export type MigrationKind = 'versioned' | 'repeatable'

// 单个已解析迁移及其稳定元数据。
export interface MigrationDefinition {
  readonly kind: MigrationKind
  readonly version: string | null
  readonly description: string
  readonly script: string
  readonly sql: string
  readonly checksum: number
  readonly database?: MigrationDatabase
}

// 同一数据库方言下待执行或已解析的迁移集合。
export interface MigrationBundle {
  readonly database: MigrationDatabase
  readonly migrations: readonly MigrationDefinition[]
}

// 迁移分析策略，同时供 Flyway 历史表的建表函数复用。
export interface MigrationOptions {
  readonly schema?: string
  readonly outOfOrder?: boolean
  readonly ignoreMissing?: boolean
  readonly table?: string
  readonly installedBy?: string
}

// 解析迁移文件名后得到的稳定元数据。
export interface ParsedMigrationFilename {
  readonly kind: MigrationKind
  readonly version: string | null
  readonly description: string
  readonly script: string
}

// Flyway 历史表的一行，字段名与列名一一对应。
export interface HistoryRow {
  readonly installedRank: number
  readonly version: string | null
  readonly description: string
  readonly type: string
  readonly script: string
  readonly checksum: number | null
  readonly installedBy: string
  readonly installedOn: string | Date
  readonly executionTime: number
  readonly success: boolean
}

// 分析器返回的待执行与异常分组。
export interface MigrationAnalysis {
  readonly pending: readonly MigrationDefinition[]
  readonly missing: readonly HistoryRow[]
  readonly future: readonly HistoryRow[]
}

// Flyway 兼容层的错误分类。
export type FlywayErrorCode =
  | 'validation'
  | 'checksum'
  | 'missing'
  | 'future'
  | 'failed'
  | 'duplicate'
  | 'execution'

// 错误上下文统一保留字段，避免调用方依赖错误消息文本。
export interface FlywayErrorContext {
  readonly version?: string | null
  readonly description?: string | null
  readonly expected?: unknown
  readonly actual?: unknown
}

// 一次迁移编排结束后的稳定摘要。
export interface MigrationResult {
  readonly initialVersion: string | null
  readonly targetVersion: string | null
  readonly migrationsExecuted: number
  readonly executed: readonly string[]
}

// 启动前迁移通道；生产连接与 HTTP 服务都不得先于它建立。
export interface MigrationRuntime {
  readonly database: MigrationDatabase
  migrate(): Promise<MigrationResult>
  status(): Promise<MigrationAnalysis>
}
