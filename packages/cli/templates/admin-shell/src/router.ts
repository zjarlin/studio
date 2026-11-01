import type { Component } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

import { pageMetadata } from '@/features/navigation/catalog.mjs'
import { isPathAccessible } from '@/features/navigation/access'
import { hasSession, safeRedirect } from '@/utils/auth'
import { pages as studioIotPages } from '@iot-pages'
// 运维工单（保养/维修/巡检/故障上报）是独立页面包，默认不引入：
// 需要工单的应用取消下面一行注释、并在 vite.config.ts 打开 @iot-workorder 别名与 modules 声明；
// 后端同时依赖 studio/lib/biz/iot-workorder（`code-studio add library` 之外要人工加模块）。
// import { pages as studioWorkorderPages } from '@iot-workorder/pages'

// 三种来源的 loader 形状不同（单文件 glob 给 modules，页面包给 pages.ts 的 loader），
// 这里统一成 vue-router 可接受的组件/懒加载入口。
const pages: Record<string, Component | (() => Promise<{ default: Component }>)> = {
  ...import.meta.glob<{ default: Component }>('/src/pages/**/*.vue'),
  // 元数据生成页面物化在 src/views/generated，页面仍由同一套文件路由与权限守卫消费。
  ...import.meta.glob<{ default: Component }>('/src/views/generated/**/*.vue'),
  ...import.meta.glob<{ default: Component }>('/src/page-packages/*/src/views/**/index.vue'),
  // 能力页面（IoT 产品与设备、告警、规则、装配等）的唯一实现在 studio/packages/iot：
  // 直接消费页面包入口，不复制副本，改一遍 studio 所有应用同时生效。
  ...studioIotPages,
  // ...studioWorkorderPages
}
const routes: RouteRecordRaw[] = Object.entries(pages)
  .filter(([file]) => !file.includes('/components/'))
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([file, component]) => {
    // 三种来源（自建页面、元数据生成页、复用包）统一按 /views 之后的部分推导路径。
    const path =
      (file.includes('/views')
        ? file.slice(file.lastIndexOf('/views') + '/views'.length)
        : file.replace('/src/pages', ''))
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
  // 菜单加载完成后裁剪未授权路由；服务端接口权限仍是最终边界。
  if (
    !to.meta.public &&
    !isPathAccessible(to.path, to.meta.group as string | undefined, to.meta.hidden === true)
  ) {
    return { path: '/home', replace: true }
  }
})
