import type { DbConnection } from '@zjarlin/platform-db/backend'
import { createMigrationRuntime, openDatabaseConnection } from './runtime.ts'
import type { MigrationBundle, MigrationResult, MigrationRuntime } from './types.ts'
import type { MigrationRuntimeOptions } from './runtime.ts'

/**
 * 在任何 HTTP 监听发生前完成迁移。
 * 迁移失败时保留原始异常，并保证监听函数不会被调用。
 */
export async function runMigrationsBeforeListen(
  migrate: () => Promise<MigrationResult>,
  listen: () => Promise<void>,
): Promise<MigrationResult> {
  const result = await migrate()
  await listen()
  return result
}

/**
 * 数据库连接在迁移成功后才允许交给 HTTP 服务使用。
 * 将迁移与监听组合成显式启动门禁，调用方无法无意绕过执行顺序。
 */
export interface MigrationStartupPlan<TConnection, TServer> {
  connect(): Promise<TConnection>
  migrate(connection: TConnection): Promise<MigrationResult>
  prepare?(connection: TConnection): Promise<void>
  listen(connection: TConnection): Promise<TServer>
}

/** 连接、迁移、监听严格串行；任一步失败都会立即终止后续步骤。 */
export async function startAfterMigrations<TConnection, TServer>(
  plan: MigrationStartupPlan<TConnection, TServer>,
): Promise<{ migration: MigrationResult; server: TServer }> {
  const connection = await plan.connect()
  const migration = await plan.migrate(connection)
  await plan.prepare?.(connection)
  const server = await plan.listen(connection)
  return { migration, server }
}

/**
 * 生产启动顺序：先在独立迁移连接上完成迁移，再开放业务连接。
 * 迁移失败时不调用 `openConnection`，避免 HTTP 服务连到半升级数据库；
 * 可选的 `prepare` 在连接建立后、HTTP 监听前执行安全初始化。
 */
export async function startProductionResources<TConnection, TServer>(
  migration: MigrationRuntime,
  openConnection: () => Promise<TConnection>,
  listen: (connection: TConnection) => Promise<TServer>,
  prepare?: (connection: TConnection) => Promise<void>,
): Promise<{ migration: MigrationResult; server: TServer; connection: TConnection }> {
  const migrationResult = await migration.migrate()
  const connection = await openConnection()
  await prepare?.(connection)
  const server = await listen(connection)
  return { migration: migrationResult, server, connection }
}

/** 通用启动参数：迁移配置、bundle 与服务器装配都显式注入。 */
export interface DatabaseStartupOptions<TServer> {
  readonly migration: MigrationRuntimeOptions
  readonly bundle: MigrationBundle
  readonly prepare?: (connection: DbConnection) => Promise<void>
  readonly listen: (connection: DbConnection) => Promise<TServer>
}

/**
 * 使用 platform-db 业务连接的一体化门禁。
 *
 * 迁移运行时先完成独立连接上的升级，随后才打开业务连接；迁移失败时不会
 * 触发业务连接或监听。连接关闭责任交给监听装配方，便于服务器生命周期统一回收。
 */
export async function startDatabaseResources<TServer>(
  options: DatabaseStartupOptions<TServer>,
): Promise<{ migration: MigrationResult; server: TServer; connection: DbConnection }> {
  const migrationRuntime = createMigrationRuntime(options.migration, options.bundle)
  return startProductionResources(
    migrationRuntime,
    () => openDatabaseConnection(options.migration),
    options.listen,
    options.prepare,
  )
}
