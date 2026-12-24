import type { Database } from './backend.js'
export interface HostDatabase extends Database {
  dialect: 'sqlite' | 'postgres'
  transaction<T>(fn: (session: Database) => Promise<T>): Promise<T>
  close(): Promise<void>
}
export declare function openDatabase(url: string, runtime: {
  postgresDriver: { connect(options: {url: string}): unknown }
  bunSqliteDriver: { connect(options: {location: string}): unknown }
  bindSqlPlaceholders: Function
}): Promise<HostDatabase>
/** 打开一个只读的 SQLite 资源库；表已存在，不做迁移。 */
export declare function openSqlite(path: string): Promise<HostDatabase>
