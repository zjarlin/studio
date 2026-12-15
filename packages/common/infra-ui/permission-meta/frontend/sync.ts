// 运行期同步端口：包只定义「保存到哪里」的接口和生命周期，HTTP/缓存/鉴权都由宿主实现。
import type { MenuCatalog } from './catalog/contracts.ts'
import { mergePluginMenuCatalog, type PluginMenuSource } from './plugin-menus.ts'

/** 宿主实现：把当前构建的资源目录交给后端保存。 */
export interface CatalogSink {
  save(payload: MenuCatalog): Promise<unknown> | unknown
}

/** Spring 风格的同步生命周期；任一回调都可省略。 */
export interface CatalogSyncHooks {
  /** 提交前改写载荷（补构建号、裁剪字段）；返回 undefined 表示沿用原载荷。 */
  beforeSync?(payload: MenuCatalog): MenuCatalog | void | Promise<MenuCatalog | void>
  /** 保存成功后。 */
  afterSync?(result: unknown, payload: MenuCatalog): void | Promise<void>
  /** 保存失败后；这里处理完仍会向上抛出，调用方可以决定是否阻断登录。 */
  onError?(error: unknown, payload: MenuCatalog): void | Promise<void>
}

export interface CatalogSyncOptions {
  catalog: MenuCatalog
  sink: CatalogSink
  hooks?: CatalogSyncHooks
  /**
   * 当前运行期插件（`.stdplug`）的页面菜单声明。
   *
   * 每次 `run()` 时取一次最新快照，和构建期 `catalog` 合并后再提交 —— 插件装卸后
   * 不必重新构建宿主，下一次同步就会带上/撤下对应的菜单声明。省略时只提交构建期目录。
   */
  runtimePlugins?: () => readonly PluginMenuSource[] | Promise<readonly PluginMenuSource[]>
  /** 例如只在平台管理员会话里同步；返回 false 时 run() 直接返回 false。 */
  shouldSync?: () => boolean
}

export interface CatalogSync {
  /** 并发调用共享同一次提交；返回是否真的提交过。 */
  run(): Promise<boolean>
}

export function createCatalogSync(options: CatalogSyncOptions): CatalogSync {
  let pending: Promise<boolean> | undefined
  return {
    run() {
      if (pending !== undefined) return pending
      if (options.shouldSync?.() === false) return Promise.resolve(false)
      const task = (async () => {
        let payload = options.catalog
        if (options.runtimePlugins !== undefined) {
          payload = mergePluginMenuCatalog(payload, await options.runtimePlugins())
        }
        const prepared = await options.hooks?.beforeSync?.(payload)
        if (prepared !== undefined) payload = prepared
        try {
          const result = await options.sink.save(payload)
          await options.hooks?.afterSync?.(result, payload)
          return true
        } catch (error) {
          await options.hooks?.onError?.(error, payload)
          throw error
        }
      })()
      pending = task.finally(() => {
        pending = undefined
      })
      return pending
    },
  }
}
