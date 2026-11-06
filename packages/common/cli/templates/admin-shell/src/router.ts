import { shallowRef } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

import { isPathAccessible } from '@/features/navigation/access'
import { hasSession, safeRedirect } from '@/utils/auth'
import { pages, catalog } from 'virtual:page-catalog'

import type { MenuRecord } from '@/features/navigation/catalog.mjs'

export const homePage = shallowRef<{ path: string; title: string; icon: string } | null>(null)

const baseRoutes: RouteRecordRaw[] = [
  { path: '/', redirect: () => homePage.value?.path ?? '/user/profile' },
  { path: '/login', name: 'login', component: () => import('@/pages/login.vue'), meta: { public: true, hidden: true, titleKey: 'account.login' } },
  { path: '/user/profile', name: 'profile', component: () => import('@/pages/user/profile.vue'), meta: { hidden: true, titleKey: 'account.personalCenter' } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/pages/[...path].vue'), meta: { hidden: true, titleKey: 'error.title' } }
]
const declarations = new Map(catalog.menus.filter((menu) => menu.type === 2).map((menu) => [menu.component, menu]))
let removeRoutes: (() => void)[] = []
export const availablePagePaths: string[] = []
export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: baseRoutes,
  scrollBehavior: () => ({ top: 0 })
})

export function installMenuRoutes(menus: readonly MenuRecord[]): void {
  const rows = new Map<string, MenuRecord>()
  const collect = (items: readonly MenuRecord[], parentId: string | number = 0) => {
    for (const item of items) {
      if (rows.has(String(item.id))) continue
      rows.set(String(item.id), { ...item, parentId: item.parentId ?? parentId })
      collect(item.children ?? [], item.id)
    }
  }
  collect(menus)
  const resolvePath = (row: MenuRecord, visited = new Set<string>()): string | null => {
    const id = String(row.id)
    if (visited.has(id) || row.status === 0) return null
    visited.add(id)
    const parent = rows.get(String(row.parentId))
    const parentPath = parent ? resolvePath(parent, visited) : ''
    if (parentPath === null || !row.path || /[?#\\]/.test(row.path) || row.path.includes('://') || row.path.split('/').some((part) => part === '..' || part === '.')) return null
    return row.path.startsWith('/') ? row.path : `${parentPath}/${row.path}`.replace(/\/{2,}/g, '/')
  }
  const routes: RouteRecordRaw[] = []
  const paths = new Set(baseRoutes.map((route) => route.path))
  for (const row of rows.values()) {
    if (row.type !== 2 || !row.component || !declarations.has(row.component)) continue
    const path = resolvePath(row)
    if (!path) continue
    if (paths.has(path)) throw new Error(`菜单路径重复或占用系统入口：${path}`)
    paths.add(path)
    routes.push({ path, name: declarations.get(row.component)?.componentName || `menu:${row.id}`, component: pages[row.component], meta: {
      titleKey: row.name, icon: row.icon, hidden: row.visible === false, noCache: row.keepAlive === false
    } } as RouteRecordRaw)
  }
  const home = routes.find((route) => route.name === 'ApplicationHome')
  homePage.value = home ? { path: home.path, title: String(home.meta?.titleKey ?? ''), icon: String(home.meta?.icon ?? 'home') } : null
  removeRoutes.forEach((remove) => remove())
  removeRoutes = routes.map((route) => router.addRoute(route))
  availablePagePaths.splice(0, availablePagePaths.length, ...routes.map((route) => route.path))
}

// 登录页在壳外展示；退出后直接访问旧地址也必须重新登录。
router.beforeEach((to) => {
  if (!to.meta.public && !hasSession()) {
    return { path: '/login', query: { redirect: to.fullPath }, replace: true }
  }
  if (to.path === '/login' && hasSession()) {
    return safeRedirect(to.query.redirect)
  }
  // 菜单加载完成后裁剪未授权路由；服务端接口权限仍是最终边界。
  if (
    !to.meta.public &&
    !isPathAccessible(to.matched.at(-1)?.path ?? to.path)
  ) {
    return { path: '/', replace: true }
  }
})
