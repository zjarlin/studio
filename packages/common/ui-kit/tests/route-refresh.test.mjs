import assert from 'node:assert/strict'
import test from 'node:test'
import { needsRouteRefresh } from '../frontend/features/navigation/route-refresh.mjs'

// 夹具用真实 vue-router：这条规则的每一处细节（同址判 duplicated、重装后是新记录、
// 新导航覆盖 pendingLocation）都是 vue-router 的语义，用假对象测等于把语义抄第二遍。
const { createRouter, createMemoryHistory } = await import('vue-router')

const record = (name) => ({ name })
const location = (matched) => ({ matched })

test('同一批路由记录：不必重新解析（这才是登录回跳被取消的那个分支）', () => {
  const login = record('login')
  assert.equal(needsRouteRefresh(location([login]), location([login])), false)
})

test('菜单重装后是同路径的新记录：必须重新解析', () => {
  // 菜单重装走 `removeRoute()` + `addRoute()`，路径不变但记录对象换了。
  // 只比 path / name / matched.length 会把这里误判成「没变」，页面于是留着旧的
  // meta（titleKey、keepAlive）与旧组件。
  assert.equal(needsRouteRefresh(location([record('menu:1')]), location([record('menu:2')])), true)
  assert.equal(needsRouteRefresh(location([record('not-found')]), location([record('menu:1')])), true)
})

test('兜底路由被真实页面替换：必须重新解析', () => {
  const notFound = record('not-found')
  const device = record('menu:1')
  assert.equal(needsRouteRefresh(location([notFound]), location([device])), true)
})

test('记录数不同一律重新解析', () => {
  const parent = record('parent')
  assert.equal(needsRouteRefresh(location([]), location([parent])), true)
  assert.equal(needsRouteRefresh(location([parent]), location([])), true)
})

test('首帧还没落地（current 缺失）按需要处理', () => {
  assert.equal(needsRouteRefresh(null, location([record('login')])), true)
  assert.equal(needsRouteRefresh(location([record('login')]), null), true)
  assert.equal(needsRouteRefresh(undefined, undefined), true)
})

test('真实 router：登录页停留时不下发空导航，落地后菜单重装才重解析', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/:pathMatch(.*)*', name: 'not-found', component: {} },
      { path: '/login', name: 'login', component: {} }
    ]
  })

  // 冷启动直接打开深层地址：先落兜底，装完菜单路由后解析结果变了。
  await router.push('/iot/device')
  assert.equal(router.currentRoute.value.name, 'not-found')
  // 此时解析结果与当前命中是同一条兜底记录：不需要为空导航承担竞态，
  // 真正需要它的时刻是下面菜单路由装好之后。
  assert.equal(needsRouteRefresh(router.currentRoute.value, router.resolve('/iot/device')), false)

  const remove = router.addRoute({ path: '/iot/device', name: 'menu:1', component: {} })
  assert.equal(needsRouteRefresh(router.currentRoute.value, router.resolve('/iot/device')), true,
    '兜底 → 真实页面：必须 replace，否则页面永远停在兜底记录上')
  await router.replace(router.currentRoute.value.fullPath)
  assert.equal(router.currentRoute.value.name, 'menu:1')

  // 已在真实页面上、解析也一致：跳过 replace（避免空导航取消别人的导航）。
  assert.equal(needsRouteRefresh(router.currentRoute.value, router.resolve('/iot/device')), false)

  // 菜单重装同一路径：记录换了，必须重新解析。
  remove()
  router.addRoute({ path: '/iot/device', name: 'menu:2', component: {} })
  assert.equal(needsRouteRefresh(router.currentRoute.value, router.resolve('/iot/device')), true)
})

test('真实 router：空导航确实会取消进行中的导航（这就是 skip 的理由）', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'app-entry', component: {} },
      { path: '/login', name: 'login', component: {} }
    ]
  })
  await router.push('/login')

  // 登录回跳 + 同一刻装配收尾时的空 replace：后者把前者 cancel 掉。
  const redirect = router.replace('/')
  const noop = router.replace('/login')
  const [redirectFailure, noopFailure] = await Promise.all([redirect, noop])
  assert.equal(noopFailure?.type, 16, '同址 replace 判 duplicated')
  assert.equal(redirectFailure?.type, 8, '回跳被判 cancelled —— 用户就停在登录页')
  assert.equal(router.currentRoute.value.name, 'login')
})
