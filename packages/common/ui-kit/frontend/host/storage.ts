/**
 * 宿主本地缓存端口。
 *
 * 两个应用壳的缓存实现与键名不同（iot 用 web-storage-cache 的命名空间键，
 * 水处理用 `${appId}:page-cache:` 前缀），因此页面包不能自己 new 一个缓存。
 * 宿主注入自己的 `useCache()` 结果与 `CACHE_KEY` 常量，包内只按语义键删除。
 */
export interface HostWsCache {
  get<T = any>(key: string): T | null | undefined
  set(key: string, value: unknown, options?: unknown): void
  delete(key: string): void
}

export interface HostStoragePort {
  useCache: () => { wsCache: HostWsCache }
  CACHE_KEY: Readonly<Record<string, string>>
}

const memory = new Map<string, unknown>()

const fallbackWsCache: HostWsCache = {
  get: <T = any>(key: string): T | null | undefined => (memory.get(key) as T) ?? null,
  set: (key: string, value: unknown) => {
    memory.set(key, value)
  },
  delete: (key: string) => {
    memory.delete(key)
  }
}

/** 页面包只用 USER / ROLE_ROUTERS 两个语义键；具体键名与命名空间由宿主注入。 */
const fallbackCacheKey = Object.freeze({
  USER: 'user',
  ROLE_ROUTERS: 'roleRouters'
})

const fallback: HostStoragePort = {
  useCache: () => ({ wsCache: fallbackWsCache }),
  CACHE_KEY: fallbackCacheKey
}

let port = fallback

/** 宿主启动时注入自己的缓存实现与键名表。 */
export function configureHostStorage(next: HostStoragePort): () => void {
  port = next
  CACHE_KEY = next.CACHE_KEY
  return () => {
    if (port === next) {
      port = fallback
      CACHE_KEY = fallback.CACHE_KEY
    }
  }
}

/** 当前宿主的缓存键名表（宿主未注入时是 iot 的默认键名）。 */
export let CACHE_KEY: Readonly<Record<string, string>> = fallbackCacheKey

/** 与宿主 `useCache()` 同形：`const { wsCache } = useCache()`。 */
export const useCache = (): { wsCache: HostWsCache } => port.useCache()
