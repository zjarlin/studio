/**
 * 各 store 模块共享的依赖。
 *
 * 不用 `@Single` 服务当参数是刻意的：每个 store 模块都是**纯函数集合**
 * `(core, session, …)`，它们不持有连接、不缓存结果。唯一持有连接的是
 * `service/memory-core.ts` 里的 `MemoryCore`，事务边界也只在那里出现。
 * 这样用例可以直接 `new MemoryCore({ db, vault: Vault.of('test') })`，
 * 不必启动 Cordis 容器。
 */
import type { DbDialect } from '@zjarlin/grm-db/backend'
import type { MemoryDb, MemorySql, MemorySession } from '../sql.ts'
import { memorySql } from '../sql.ts'
import type { Vault } from '../cipher.ts'

export interface Core {
  readonly db: MemoryDb
  readonly sql: MemorySql
  readonly vault: Vault
  now(): number
}

export interface CoreOptions {
  readonly db: MemoryDb
  readonly vault: Vault
  readonly now?: () => number
}

export function createCore(options: CoreOptions): Core {
  const sql = memorySql(options.db)
  return {
    db: options.db,
    sql,
    vault: options.vault,
    now: options.now ?? (() => Date.now()),
  }
}

export { memorySql }
export type { DbDialect, MemoryDb, MemorySession }

/** 布尔列的读数归一：PG 回 `true/false`，sql.js 回 `1/0`。 */
export function boolOf(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return value === '1' || value.toLowerCase() === 'true'
  return false
}

/** 数字列：sql.js 可能给 `number` 或（对 64 位）`number`；字符串也接住。 */
export function numberOf(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
  }
  return fallback
}

export function textOf(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback
  return String(value)
}

export function nullableTextOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

/** JSON 列：PG 的 `jsonb` 回来是对象，SQLite 是 TEXT。 */
export function jsonOf<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'object') return value as T
  try {
    return JSON.parse(String(value)) as T
  } catch {
    return fallback
  }
}

/** 字节列：PG 的 `bytea` 回来是 `Buffer`，sql.js 是 `Uint8Array`。 */
export function bytesOf(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value
  if (typeof value === 'string') return new TextEncoder().encode(value)
  return new Uint8Array(0)
}

/** `LIKE` 通配符按字面处理（与旧插件一致：`%` / `_` 不当通配）。 */
export function likePattern(query: string): string {
  return `%${query.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
}
