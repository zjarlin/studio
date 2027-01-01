import { expect, test } from 'bun:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createRegistry, resolvePagePath } from '../../frontend/kernel/registry.ts'
import { createPageRouteSync, pageRouteName } from '../../frontend/plugins/layout/pageRoutes.ts'

const PageHost = { render: () => null }

function routerOf() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: PageHost },
      { path: '/:id?', name: 'page', component: PageHost },
      { path: '/:pathMatch(.*)*', name: 'not-found', component: PageHost },
    ],
  })
}

test('多级页面路径注册为真实 Vue 路由，页签不再命中 not-found', async () => {
  const registry = createRegistry()
  registry.register('page', {
    id: 'lc_system_login_log', title: '登录日志', icon: 'key',
    menu: { path: '/system/log/login-log-page', hidden: false }, mount() {},
  })
  const router = routerOf()
  const sync = createPageRouteSync(router, PageHost, registry.pages)
  try {
    sync.sync()
    await router.push('/system/log/login-log-page')
    expect(router.currentRoute.value.name).toBe(pageRouteName('lc_system_login_log'))
    expect(router.currentRoute.value.meta).toMatchObject({ title: '登录日志', hidden: false })
    await router.push('/scada')
    expect(router.currentRoute.value.name).toBe('page')
  } finally { sync.dispose() }
})

test('页面异步注册后把当前命中的兜底路由重新解析，隐藏页面仍标记 hidden', async () => {
  const registry = createRegistry()
  const router = routerOf()
  const sync = createPageRouteSync(router, PageHost, registry.pages)
  try {
    sync.sync()
    await router.push('/system/log/login-log-page')
    expect(router.currentRoute.value.name).toBe('not-found')
    registry.register('page', {
      id: 'lc_system_login_log', title: '登录日志',
      menu: { path: '/system/log/login-log-page' }, mount() {},
    })
    sync.sync()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(router.currentRoute.value.name).toBe(pageRouteName('lc_system_login_log'))
    registry.register('page', { id: 'user/profile', title: '个人中心', menu: { hidden: true }, mount() {} })
    sync.sync()
    await router.push('/user/profile')
    expect(router.currentRoute.value.name).toBe(pageRouteName('user/profile'))
    expect(router.currentRoute.value.meta.hidden).toBe(true)
  } finally { sync.dispose(); await router.push('/user/profile').catch(() => {}) }
})

test('页面卸载后路由随之移除并回到未注册状态', async () => {
  const registry = createRegistry()
  const router = routerOf()
  const sync = createPageRouteSync(router, PageHost, registry.pages)
  try {
    const remove = registry.register('page', {
      id: 'lc_system_login_log', title: '登录日志',
      menu: { path: '/system/log/login-log-page' }, mount() {},
    })
    sync.sync()
    expect(resolvePagePath([...registry.pages.values()][0])).toBe('/system/log/login-log-page')
    remove()
    sync.sync()
    await router.push('/system/log/login-log-page')
    expect(router.currentRoute.value.name).toBe('not-found')
  } finally { sync.dispose() }
})

test('同一 id 重新注册（源码调试热更新）不抛错，并递增 revisions 让页面重挂', () => {
  const registry = createRegistry()
  const page = { id: 'scada', title: '画面工作台', menu: { path: '/scada' }, mount() {} }
  registry.register('page', page)
  expect(registry.revisions.get('scada')).toBe(1)
  registry.register('page', { ...page, title: '画面工作台（新）' })
  expect(registry.revisions.get('scada')).toBe(2)
  expect(registry.pages.get('scada').title).toBe('画面工作台（新）')
})
