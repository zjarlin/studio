import { createMigrationRuntime } from './runtime.ts'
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
