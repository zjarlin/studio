import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_STORAGE, type HostWsCache, type HostStoragePort } from '../../shared/storage.ts'

/**
 * 宿主本地缓存端口。
 *
 * 页面包不能自己 new 一个缓存：键名前缀、介质与命名空间属于宿主。
 * 宿主把 `useCache()` 与 `CACHE_KEY` 常量绑定到 `HOST_STORAGE`，包内只按语义键删除。
 */
export type { HostWsCache, HostStoragePort } from '../../shared/storage.ts'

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
const fallbackCacheKey: Readonly<Record<string, string>> = Object.freeze({
  USER: 'user',
  ROLE_ROUTERS: 'roleRouters'
})

const fallback: HostStoragePort = {
  useCache: () => ({ wsCache: fallbackWsCache }),
  CACHE_KEY: fallbackCacheKey
}

const current = (): HostStoragePort => getServiceOptional(HOST_STORAGE) ?? fallback

let port: HostStoragePort = current()

/** 当前宿主的缓存键名表（宿主未注入时是包内默认键名）。 */
export let CACHE_KEY: Readonly<Record<string, string>> = port.CACHE_KEY

onResolverChange(() => {
  port = current()
  CACHE_KEY = port.CACHE_KEY
})

/** 与宿主 `useCache()` 同形：`const { wsCache } = useCache()`。 */
export const useCache = (): { wsCache: HostWsCache } => port.useCache()
