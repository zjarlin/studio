import assert from 'node:assert/strict'
import test from 'node:test'
import { selectMenuItems, selectShell } from '../../frontend/shell/shellSelection.ts'

const route = ({ meta = {}, name = 'page', query = {}, matched = true } = {}) => ({
  matched: matched ? [{}] : [],
  meta,
  name,
  query
})

const select = (overrides = {}) =>
  selectShell({
    route: route(),
    authConfigured: false,
    sessionActive: false,
    ...overrides
  })

test('没有认证端口的底座不登录也挂后台壳，入口门同样保留顶栏、侧栏与设置', () => {
  assert.equal(select(), 'admin')
  assert.equal(select({ route: route({ meta: { public: true } }) }), 'admin')
  assert.equal(select({ route: route({ name: 'app-entry' }) }), 'admin')
})

test('装有认证端口时，未登录与公开页默认保持无壳', () => {
  assert.equal(select({ authConfigured: true }), 'fullscreen')
  assert.equal(
    select({ authConfigured: true, route: route({ meta: { public: true } }) }),
    'fullscreen'
  )
  assert.equal(select({ authConfigured: true, sessionActive: true }), 'admin')
})

test('公开页的显式形状优先于登录状态，未登录的受保护页仍先保持无壳', () => {
  assert.equal(
    select({
      authConfigured: true,
      route: route({ meta: { public: true, layout: 'admin' } })
    }),
    'admin'
  )
  assert.equal(
    select({
      authConfigured: false,
      route: route({ meta: { public: true, layout: 'mobile' } })
    }),
    'mobile'
  )
  assert.equal(
    select({
      authConfigured: true,
      sessionActive: true,
      route: route({ meta: { layout: 'fullscreen' } })
    }),
    'fullscreen'
  )
  assert.equal(
    select({
      authConfigured: true,
      route: route({ meta: { layout: 'mobile' } })
    }),
    'fullscreen'
  )
})

test('运行态、入口门、未匹配页与兼容形状仍按原规则选壳', () => {
  assert.equal(
    select({
      authConfigured: true,
      sessionActive: true,
      route: route({ query: { mode: 'run' }, meta: { layout: 'admin' } })
    }),
    'fullscreen'
  )
  assert.equal(
    select({ authConfigured: true, route: route({ name: 'app-entry' }) }),
    'fullscreen'
  )
  assert.equal(select({ route: route({ name: 'not-found' }) }), 'fullscreen')
  assert.equal(select({ route: route({ name: 'page', matched: false }) }), 'fullscreen')
  assert.equal(select({ route: route({ meta: { mobileScreen: true } }) }), 'mobile')
  assert.equal(select({ component: { layout: 'mobile' } }), 'mobile')
})

test('无认证底座保留宿主静态菜单，登录后的认证宿主只消费会话菜单', () => {
  const staticMenu = [{ id: '/base', label: '底座' }]
  const sessionMenu = [{ id: '/user', label: '用户菜单' }]

  assert.deepEqual(
    selectMenuItems({
      hostItems: staticMenu,
      sessionItems: [],
      authConfigured: false,
      sessionActive: false
    }),
    staticMenu
  )
  assert.deepEqual(
    selectMenuItems({
      hostItems: staticMenu,
      sessionItems: sessionMenu,
      authConfigured: true,
      sessionActive: true
    }),
    sessionMenu
  )
  assert.deepEqual(
    selectMenuItems({
      hostItems: staticMenu,
      sessionItems: sessionMenu,
      authConfigured: true,
      sessionActive: false
    }),
    staticMenu
  )
  assert.deepEqual(
    selectMenuItems({
      sessionItems: sessionMenu,
      authConfigured: true,
      sessionActive: false
    }),
    []
  )
})
