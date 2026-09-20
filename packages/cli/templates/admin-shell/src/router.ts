import type { Component } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { t } from '@/locales'

// 页面文件决定路由；这里仅补充菜单文案和图标，不重复维护路由结构。
const pageMetadata: Record<string, { titleKey: string; icon: string; order: number }> = {
  '/home': { titleKey: 'app.home', icon: 'home', order: 0 },
  '/examples/crud': { titleKey: 'examples.crud.title', icon: 'table', order: 1 },
  '/examples/tree-table': { titleKey: 'examples.treeTable.title', icon: 'tree', order: 2 }
}

const pages = import.meta.glob<{ default: Component }>('/src/pages/**/*.vue')
const routes: RouteRecordRaw[] = Object.entries(pages)
  .filter(([file]) => !file.includes('/components/'))
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([file, component]) => {
    const path =
      file
        .replace('/src/pages', '')
        .replace(/\.vue$/, '')
        .replace(/\/index$/, '') || '/'
    if (path === '/[...path]') {
      return {
        path: '/:pathMatch(.*)*',
        name: 'not-found',
        component,
        meta: { titleKey: 'error.title', hidden: true }
      }
    }
    const metadata = pageMetadata[path] ?? { titleKey: path.slice(1), icon: 'page', order: 100 }
    return { path, name: path.slice(1), component, meta: metadata }
  })

export const navigation = routes
  .filter((route) => !route.meta?.hidden)
  .sort((left, right) => Number(left.meta?.order) - Number(right.meta?.order))
  .map((route) => ({
    path: route.path,
    title: t(String(route.meta?.titleKey)),
    icon: String(route.meta?.icon)
  }))

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [{ path: '/', redirect: '/home' }, ...routes],
  scrollBehavior: () => ({ top: 0 })
})
