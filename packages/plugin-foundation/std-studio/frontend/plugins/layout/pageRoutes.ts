import type { Component } from 'vue'
import type { Router } from 'vue-router'
import { resolvePagePath, type Entry } from '../../kernel/registry'

export function pageRouteName(id: string) {
  return `std-page:${id}`
}

/**
 * 把 std:layout 注册的页面同步成真正的 Vue Router 路由。
 *
 * 底座静态路由只有 `/:id?` 与兜底 `/:pathMatch(.*)*`，多级路径（例如
 * `/system/log/login-log-page`）会落进 not-found：页签依靠 route.name 判定，
 * 因而不会生成页签。这里按菜单路径 addRoute，并在页面异步注册/卸载后重新解析
 * 当前命中的兜底路由。
 */
export function createPageRouteSync(
  router: Router,
  component: Component,
  pages: ReadonlyMap<string, Entry>,
) {
  const registered = new Map<string, { id: string; remove: () => void }>()

  const sync = () => {
    const wanted = new Map<string, Entry>()
    for (const entry of pages.values()) wanted.set(resolvePagePath(entry), entry)

    for (const [path, current] of [...registered]) {
      if (wanted.get(path)?.id === current.id) continue
      current.remove()
      registered.delete(path)
    }

    for (const [path, entry] of wanted) {
      if (registered.has(path)) continue
      const remove = router.addRoute({
        path: entry.subpaths ? `${path}/:subpath(.*)*` : path,
        name: pageRouteName(entry.id),
        component,
        meta: { title: entry.title, icon: entry.icon, hidden: entry.menu?.hidden === true },
      })
      registered.set(path, { id: entry.id, remove })
    }

    const active = router.currentRoute.value
    const current = wanted.get(active.path)
    if (current && active.name !== pageRouteName(current.id)) {
      void router.replace(active.fullPath).catch(() => undefined)
    }
    // 同一路径热更新重新注册时页面组件要重挂：PageHost 的 key 跟着 `registry.revisions` 变，
    // 这里不动路由，只确保页面重新注册后路由仍然命中。
  }

  const dispose = () => {
    for (const item of registered.values()) item.remove()
    registered.clear()
  }

  return { sync, dispose }
}
