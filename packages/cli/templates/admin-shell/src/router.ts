import type { Component } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

import { pageMetadata } from '@/features/navigation/catalog.mjs'
import { hasSession, safeRedirect } from '@/utils/auth'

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
    const metadata =
      path === '/login'
        ? { titleKey: 'account.login', hidden: true, public: true }
        : path === '/user/profile'
          ? { titleKey: 'account.personalCenter', icon: 'user', hidden: true, showTab: true }
          : pageMetadata[path] ?? { titleKey: path.slice(1), icon: 'page', order: 100 }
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

export const availablePagePaths = routes.map((route) => route.path)

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [{ path: '/', redirect: '/home' }, ...routes],
  scrollBehavior: () => ({ top: 0 })
})

// 登录页在壳外展示；退出后直接访问旧地址也必须重新登录。
router.beforeEach((to) => {
  if (!to.meta.public && !hasSession()) {
    return { path: '/login', query: { redirect: to.fullPath }, replace: true }
  }
  if (to.path === '/login' && hasSession()) {
    return safeRedirect(to.query.redirect)
  }
})
