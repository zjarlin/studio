import { shallowReactive, type Component, type InjectionKey, inject } from 'vue'
import type { Context } from '@deepseek-ai/cordis'
import type { PageAction, PageMenu } from '@zjarlin/plugin-sdk/frontend'

export type Entry = {
  id: string
  title: string
  icon?: string
  layout?: 'admin' | 'mobile' | 'fullscreen'
  slot?: string
  menu?: PageMenu
  /** 页面自己用 vue-router 管理子路径时，宿主把 `<路径>/*` 都交给同一页面实例。 */
  subpaths?: boolean
  actions?: readonly PageAction[]
  /** 注册该页面的插件 id（来自 fiber.name），供菜单目录的 metaId 前缀使用。 */
  pluginId?: string
} & (
  | { component: Component; mount?: never }
  | { component?: never; mount: (target: HTMLElement) => void | (() => void) }
)

/** 页面声明落到浏览器路由的唯一规则；侧栏、页签与页面查找都从这里取路径。 */
export function resolvePagePath(entry: Pick<Entry, 'id' | 'menu'>): string {
  if (entry.id === '') return '/'
  const explicit = entry.menu?.path?.trim()
  if (explicit) return normalizeRoutePath(joinRoutePath(entry.menu?.parent, explicit))
  const parent = entry.menu?.parent?.trim()
  return normalizeRoutePath(parent ? joinRoutePath(parent, entry.id) : `/${entry.id}`)
}

export function findPageByPath(pages: ReadonlyMap<string, Entry>, path: string): Entry | undefined {
  const entries = Array.from(pages.values())
  const exact = entries.find((entry) => resolvePagePath(entry) === path)
  if (exact) return exact
  let matched: Entry | undefined
  let matchedLength = -1
  for (const entry of entries) {
    if (!entry.subpaths) continue
    const base = resolvePagePath(entry)
    if (!path.startsWith(`${base}/`)) continue
    if (base.length > matchedLength) {
      matched = entry
      matchedLength = base.length
    }
  }
  return matched
}

function joinRoutePath(parent: string | undefined, child: string): string {
  if (child.startsWith('/') || !parent) return child
  return `${parent.replace(/\/+$/, '')}/${child}`
}

function normalizeRoutePath(value: string): string {
  const path = `/${value.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/')}`
  return path === '/' || path === '//' ? '/' : path
}

export function createRegistry() {
  const pages = shallowReactive(new Map<string, Entry>())
  const slots = shallowReactive(new Map<string, Entry>())
  /**
   * 条目版本号：同一 `id` 重新注册（源码调试里插件入口热更新会重跑 `registerPage`）
   * 时递增，页面组件据此重挂。只改 `pages` 的 map 值不会触发 `v-if` 之外的变化。
   */
  const revisions = shallowReactive(new Map<string, number>())
  function bump(key: string) {
    revisions.set(key, (revisions.get(key) ?? 0) + 1)
  }
  function register(kind: 'page' | 'slot', item: Entry) {
    const list = kind === 'page' ? pages : slots
    const key = kind === 'page' ? item.id : `${item.slot}:${item.id}`
    if (list.has(key)) {
      // 同一插件热更新重注册：旧 entry 的清理还在排队时不能直接抛错，
      // 直接用新 entry 覆盖并递增版本号。
      list.set(key, item)
      bump(key)
      return () => {
        if (list.get(key) === item) list.delete(key)
      }
    }
    if (kind === 'page') {
      const path = resolvePagePath(item)
      const owner = [...pages.values()].find((entry) => resolvePagePath(entry) === path)
      if (owner) {
        throw Error(`菜单路径冲突：${path} 已由 ${owner.id} 占用（本次注册 ${item.id}）`)
      }
    }
    list.set(key, item)
    bump(key)
    return () => {
      if (list.get(key) === item) list.delete(key)
    }
  }
  return { pages, slots, revisions, register }
}
export type Registry = ReturnType<typeof createRegistry>
export const contextKey: InjectionKey<Context> = Symbol('studio')
export function service<T>(name: string): T {
  const value = inject(contextKey)?.get(name)
  if (!value) {
    throw Error(`服务不可用：${name}`)
  }
  return value
}
export function contribute(ctx: Context, entry: Entry) {
  const registry = ctx.get('std:layout')! as Registry
  const withOwner = { ...entry, pluginId: ctx.fiber?.name ?? entry.pluginId }
  ctx.effect(() => registry.register(entry.slot ? 'slot' : 'page', withOwner))
}
