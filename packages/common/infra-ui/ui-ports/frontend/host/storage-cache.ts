import { appConfig } from '@zjarlin/config-center/host'

/**
 * 页面缓存（`HOST_STORAGE` 端口的默认实现）。
 *
 * 文件以前叫 `frontend/hooks/useCache.ts` —— `hooks/` 是按后缀分的目录，而它真正的
 * 归属是**存储端口**：键名前缀取自 `appConfig.appId`，介质是 `localStorage`，
 * 与 `host/storage.ts`（端口读侧）是一对，所以挪到它旁边。
 */
export const CACHE_KEY = {
  USER: 'user',
  ROLE_ROUTERS: 'role-routers',
  DICT_CACHE: 'dicts'
} as const

const storageKey = (key: string) => `${appConfig.appId}:page-cache:${key}`

export const useCache = () => ({
  wsCache: {
    get: <T = unknown>(key: string): T | null => {
      const value = localStorage.getItem(storageKey(key))
      return value === null ? null : (JSON.parse(value) as T)
    },
    set: (key: string, value: unknown) => {
      localStorage.setItem(storageKey(key), JSON.stringify(value))
    },
    delete: (key: string) => {
      localStorage.removeItem(storageKey(key))
    }
  }
})
