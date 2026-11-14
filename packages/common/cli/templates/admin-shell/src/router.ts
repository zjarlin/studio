import { shallowRef } from 'vue'
import { configureHostRouter } from '@ui-kit/host/router'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

import { isPathAccessible } from '@ui-kit/features/navigation/access'
import { hasSession, safeRedirect } from '@ui-kit/utils/auth'
import { pages, catalog } from 'virtual:page-catalog'

import { declaredComponentsByPath, type MenuRecord } from '@ui-kit/features/navigation/catalog.mjs'

export const homePage = shallowRef<{ path: string; title: string; icon: string } | null>(null)

const baseRoutes: RouteRecordRaw[] = [
  // 应用根入口先渲染装配态，homePage 就绪后再跳（见 layout/HomeEntry.vue）。
  // 不能在这里 redirect 到 `homePage ?? '/user/profile'`：首帧菜单还没装配，
  // 装配失败的用户会被改写到个人中心，登录回跳也会把这个退化目标当成原始地址。
  { path: '/', name: 'app-entry', component: () => import('@ui-kit/layout/HomeEntry.vue'), meta: { hidden: true } },
  // 登录页属于独立功能包 `@zjarlin/feature-login`：宿主只挂路由，不复制页面。
  { path: '/login', name: 'login', component: () => import('@zjarlin/feature-login/page'), meta: { public: true, hidden: true, titleKey: 'account.login' } },
  { path: '/user/profile', name: 'profile', component: () => import('@/pages/user/profile.vue'), meta: { hidden: true, titleKey: 'account.personalCenter' } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/pages/[...path].vue'), meta: { hidden: true, titleKey: 'error.title' } }
]
const declarations = new Map(catalog.menus.filter((menu) => menu.type === 2).map((menu) => [menu.component, menu]))
// 构建产物里「完整 URL → 组件」：菜单组件名与当前构建不一致时按路径兜底（见 installMenuRoutes）。
const componentByPath = declaredComponentsByPath(catalog)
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
    // 权限接口不返回 type：有 component 即可挂载页面，只有显式 type=1/3 才是目录/按钮。
    const type = Number(row.type)
    if (Number.isFinite(type) && type !== 2) continue
    const path = resolvePath(row)
    if (!path) continue
    // 组件名优先用数据库值；本次构建里没有就按路径找回构建产物的组件（见 componentByPath）。
    const component = row.component && declarations.has(row.component)
      ? row.component
      : componentByPath.get(path)
    if (!component || !declarations.has(component)) continue
    if (component !== row.component) {
      console.warn(`菜单 ${row.name}（${path}）的组件 ${row.component ?? '(空)'} 不在当前构建中，按路径挂载为 ${component}`)
    }
    if (paths.has(path)) throw new Error(`菜单路径重复或占用系统入口：${path}`)
    paths.add(path)
    // 复用同一组件的菜单各有身份，避免后注册页面覆盖先前路由。
    routes.push({ path, name: componentByPath.get(path) === component
      ? declarations.get(component)?.componentName || `menu:${row.id}`
      : `menu:${row.id}`, component: pages[component], meta: {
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
router.beforeEach(async (to) => {
  if (!to.meta.public && !hasSession()) {
    // `/` 现在是入口门（HomeEntry）：装配完成后由它自己跳到首页，登录回跳记 `/` 即可。
    // 深层地址记原始 fullPath；`redirectedFrom` 兜住旧行为留下的重定向来源。
    const fromAppRoot = to.path === '/' || to.redirectedFrom?.path === '/'
    return { path: '/login', query: { redirect: fromAppRoot ? '/' : to.fullPath }, replace: true }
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

configureHostRouter({
  router,
  homePage,
  availablePagePaths,
  installMenuRoutes: (menus) => installMenuRoutes(menus as readonly MenuRecord[])
})
