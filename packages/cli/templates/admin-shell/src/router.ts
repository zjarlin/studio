import type { Component } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { t } from '@/locales'

interface PageMetadata {
  titleKey: string
  icon: string
  order: number
  group?: string
  hidden?: boolean
}

// 页面文件决定路由；元信息只提供排序、分组和显示文案。
const pageMetadata: Record<string, PageMetadata> = {
  '/home': { titleKey: 'app.home', icon: 'home', order: 0 },
  '/system/user': { titleKey: 'system.user', icon: 'user', order: 10, group: 'system' },
  '/system/role': { titleKey: 'system.role', icon: 'key', order: 11, group: 'system' },
  '/system/menu': { titleKey: 'system.menu', icon: 'menu', order: 12, group: 'system' },
  '/system/dept': { titleKey: 'system.dept', icon: 'tree', order: 13, group: 'system' },
  '/system/post': { titleKey: 'system.post', icon: 'page', order: 14, group: 'system' },
  '/system/dict': { titleKey: 'system.dict', icon: 'table', order: 15, group: 'system' },
  '/system/dict/data': {
    titleKey: 'system.dictData',
    icon: 'table',
    order: 16,
    group: 'system',
    hidden: true
  },
  '/system/loginlog': { titleKey: 'system.loginlog', icon: 'page', order: 17, group: 'system' },
  '/system/operatelog': { titleKey: 'system.operatelog', icon: 'page', order: 18, group: 'system' },
  '/infra/config': { titleKey: 'infra.config', icon: 'setting', order: 20, group: 'infra' },
  '/infra/file': { titleKey: 'infra.file', icon: 'folder', order: 21, group: 'infra' },
  '/infra/fileConfig': { titleKey: 'infra.fileConfig', icon: 'setting', order: 22, group: 'infra' },
  '/infra/apiAccessLog': {
    titleKey: 'infra.apiAccessLog',
    icon: 'page',
    order: 23,
    group: 'infra'
  },
  '/infra/apiErrorLog': { titleKey: 'infra.apiErrorLog', icon: 'page', order: 24, group: 'infra' },
  '/examples/crud': {
    titleKey: 'examples.crud.title',
    icon: 'table',
    order: 30,
    group: 'examples'
  },
  '/examples/tree-table': {
    titleKey: 'examples.treeTable.title',
    icon: 'tree',
    order: 31,
    group: 'examples'
  }
}

const pages = {
  ...import.meta.glob<{ default: Component }>('/src/pages/**/*.vue'),
  ...import.meta.glob<{ default: Component }>('/src/page-packages/*/src/views/**/index.vue')
}
const routes: RouteRecordRaw[] = Object.entries(pages)
  .filter(([file]) => !file.includes('/components/'))
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([file, component]) => {
    const path =
      file
        .replace(/^\/src\/page-packages\/[^/]+\/src\/views/, '')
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
    return {
      path: path === '/system/dict/data' ? '/dict/type/data/:dictType' : path,
      name: path.slice(1),
      component,
      meta: { ...metadata }
    }
  })

const registeredPaths = new Set<string>()
for (const route of routes) {
  if (registeredPaths.has(route.path)) {
    throw new Error(`页面路由冲突：${route.path}`)
  }
  registeredPaths.add(route.path)
}

export interface NavigationItem {
  path: string
  title: string
  icon: string
  children?: NavigationItem[]
}

export const navigation: NavigationItem[] = []
for (const route of routes
  .filter((entry) => !entry.meta?.hidden)
  .sort((left, right) => Number(left.meta?.order) - Number(right.meta?.order))) {
  const item = {
    path: route.path,
    title: t(String(route.meta?.titleKey)),
    icon: String(route.meta?.icon)
  }
  const group = route.meta?.group as string | undefined
  if (!group) {
    navigation.push(item)
    continue
  }
  let parent = navigation.find((entry) => entry.path === `/${group}`)
  if (!parent) {
    parent = { path: `/${group}`, title: t(`app.${group}`), icon: group, children: [] }
    navigation.push(parent)
  }
  parent.children!.push(item)
}

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [{ path: '/', redirect: '/home' }, ...routes],
  scrollBehavior: () => ({ top: 0 })
})
