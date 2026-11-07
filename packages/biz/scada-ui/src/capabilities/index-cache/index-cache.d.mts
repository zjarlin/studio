// 索引缓存机制（白皮书 §5.2.3）的公开契约。

export interface ReadCacheStats {
  size: number
  capacity: number
  hits: number
  misses: number
  hitRate: number
}

export interface ReadCache {
  get(key: string, now?: number): { hit: boolean; value: unknown }
  put(key: string, value: unknown, now?: number): number
  invalidate(key: string): boolean
  clear(): void
  keys(): string[]
  stats(): ReadCacheStats
}

export interface WriteCacheStats {
  pending: number
  flushThreshold: number
  flushIntervalMillis: number | null
  dirtySince: number | null
}

export interface WriteCache {
  write(key: string, value: unknown, now?: number): number
  shouldFlush(now?: number): boolean
  flush(): [string, unknown][]
  snapshot(): [string, unknown][]
  discard(key: string): boolean
  stats(): WriteCacheStats
}

export interface QueryCache {
  key(query: unknown): string
  get(query: unknown): { hit: boolean; value: unknown }
  put(query: unknown, rows: unknown): number
  invalidatePrefix(prefix: string): number
  clear(): void
  stats(): ReadCacheStats
}

export function createReadCache(options?: { capacity?: number; ttlMillis?: number | null }): ReadCache
export function createWriteCache(options?: { flushThreshold?: number; flushIntervalMillis?: number | null }): WriteCache
export function createQueryCache(options?: { capacity?: number }): QueryCache
export function normalize(value: unknown): string
