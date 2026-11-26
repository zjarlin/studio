import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyTabCommand,
  cacheKeyOf,
  cacheQueryKeysOf,
  closeTab,
  tabKeyOf,
  upsertTab,
  withPinnedHome
} from '../../frontend/shell/pageTabs.mjs'

const tab = (key, path = key, title = key) => ({ key, path, title, icon: 'page' })

test('页签身份取路由路径，query 不参与', () => {
  assert.equal(tabKeyOf('/scada/screen'), '/scada/screen')
  assert.equal(tabKeyOf('/inspection/tasks/12'), '/inspection/tasks/12')
  assert.equal(tabKeyOf(undefined), '')
})

test('同一页面内 query 变化只更新落点，不新增页签', () => {
  const first = [tab('/home'), tab('/scada/screen', '/scada/screen?tool=drawing')]
  const next = upsertTab(first, tab('/scada/screen', '/scada/screen?tool=dashboards'))
  assert.equal(next.length, 2)
  assert.equal(next[1].path, '/scada/screen?tool=dashboards')
})

test('不同路径各自成签，顺序按首次打开', () => {
  const tabs = upsertTab([tab('/home')], tab('/scada/screen', '/scada/screen?view=a'))
  const withDetail = upsertTab(tabs, tab('/inspection/tasks/12'))
  assert.deepEqual(
    withDetail.map((item) => item.key),
    ['/home', '/scada/screen', '/inspection/tasks/12']
  )
})

test('首页固定在第一，切换首页会清掉旧首页页签', () => {
  const tabs = [tab('/old-home'), tab('/scada/screen')]
  const next = withPinnedHome(tabs, { path: '/home', title: '首页' }, { path: '/old-home' })
  assert.deepEqual(
    next.map((item) => item.key),
    ['/home', '/scada/screen']
  )
})

test('批量关闭保留固定页签与目标页签', () => {
  const tabs = ['/home', '/a', '/b', '/c'].map((path) => tab(path))
  assert.deepEqual(
    applyTabCommand(tabs, 'closeOther', '/b', '/home').map((item) => item.key),
    ['/home', '/b']
  )
  assert.deepEqual(
    applyTabCommand(tabs, 'closeLeft', '/b', '/home').map((item) => item.key),
    ['/home', '/b', '/c']
  )
  assert.deepEqual(
    applyTabCommand(tabs, 'closeRight', '/b', '/home').map((item) => item.key),
    ['/home', '/a', '/b']
  )
  assert.deepEqual(
    applyTabCommand(tabs, 'closeAll', '/b', '/home').map((item) => item.key),
    ['/home']
  )
})

test('关闭当前页签时给出左侧邻居作为落点', () => {
  const tabs = ['/home', '/a', '/b'].map((path) => tab(path))
  const result = closeTab(tabs, '/b')
  assert.deepEqual(
    result.tabs.map((item) => item.key),
    ['/home', '/a']
  )
  assert.equal(result.next.key, '/a')
  assert.equal(closeTab(tabs, '/missing').next, undefined)
})

// --- KeepAlive 缓存身份 ---
test('默认缓存身份只认路由路径，query 变化复用同一实例', () => {
  assert.equal(cacheKeyOf('/scada/screen', { tool: 'drawing', view: 'v1' }), '/scada/screen')
  assert.equal(
    cacheKeyOf('/scada/screen', { tool: 'dashboards' }),
    cacheKeyOf('/scada/screen', { tool: 'drawing' })
  )
})

test('声明的 cacheQuery 键参与缓存身份，空值也占位', () => {
  assert.equal(cacheKeyOf('/job/job-log', { id: '7', page: 2 }, ['id']), '/job/job-log?id=7')
  assert.notEqual(
    cacheKeyOf('/job/job-log', { id: '7' }, ['id']),
    cacheKeyOf('/job/job-log', { id: '8' }, ['id'])
  )
  assert.equal(cacheKeyOf('/job/job-log', {}, ['id']), '/job/job-log?id=')
  // 未声明的键仍然不影响身份：翻页不会重建页面。
  assert.equal(
    cacheKeyOf('/job/job-log', { id: '7', page: 1 }, ['id']),
    cacheKeyOf('/job/job-log', { id: '7', page: 4 }, ['id'])
  )
  assert.equal(cacheKeyOf(undefined, {}, []), '')
})

test('缓存键来源：路由 meta 优先，其次组件 defineOptions，默认空', () => {
  assert.deepEqual(cacheQueryKeysOf({ cacheQuery: ['id', 'tab'] }, undefined), ['id', 'tab'])
  assert.deepEqual(cacheQueryKeysOf({}, { cacheQueryKeys: ['id'] }), ['id'])
  assert.deepEqual(cacheQueryKeysOf({}, { type: { cacheQueryKeys: ['a'] } }), ['a'])
  assert.deepEqual(cacheQueryKeysOf({}, {}), [])
  assert.deepEqual(cacheQueryKeysOf(undefined, undefined), [])
})
