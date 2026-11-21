import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_STORAGE: Token<HostStoragePort> = Symbol.for('host:storage')

export interface HostWsCache {
  get<T = any>(key: string): T | null | undefined
  set(key: string, value: unknown, options?: unknown): void
  delete(key: string): void
}

export interface HostStoragePort {
  useCache: () => { wsCache: HostWsCache }
  CACHE_KEY: Readonly<Record<string, string>>
}
