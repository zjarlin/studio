import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { HOST_STORAGE } from '../shared/storage.ts'
import { CACHE_KEY, useCache } from './host/storage-cache.ts'

export { IconRendererCompiletimePlugin } from './host-icon-renderer.ts'
export { HostViewportCompiletimePlugin } from './host/viewport-plugin.ts'

type KernelContext = Context

/** 页面缓存端口：页签、角色路由与字典共用同一命名空间。 */
@Single(HOST_STORAGE)
export class HostStorageBean {
  static readonly cordisValue = (value: HostStorageBean) => ({ value })

  readonly CACHE_KEY = CACHE_KEY
  readonly useCache = useCache
}

@Single(CompiletimePlugin)
export class PageCacheCompiletimePlugin extends CompiletimePlugin {
  readonly manifest = {
    id: 'host/storage',
    name: '页面缓存',
    description: '提供页签、角色路由与字典的本地缓存端口。'
  } satisfies CompiletimePluginManifest

  override readonly phase = 'provide' as const

  override apply(root: KernelContext): void {
    root.di.get(HOST_STORAGE)
  }
}
