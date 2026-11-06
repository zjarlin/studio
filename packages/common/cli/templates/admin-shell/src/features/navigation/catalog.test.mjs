import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNavigation, collectAccessiblePaths, collectNoCachePaths } from './catalog.mjs'
import { createDefaultMenus } from './defaults.mjs'

const menus = [{ id: 1, type: 1, path: '/custom', name: '配置目录', children: [
  { id: 2, type: 2, path: 'members', name: '配置名称', icon: 'ep:key', component: 'system/user/index', keepAlive: false },
  { id: 3, type: 2, path: 'details', name: '隐藏详情', visible: false },
  { id: 4, type: 2, path: 'disabled', name: '停用', status: 0 }
] }]
const paths = ['/custom/members', '/custom/details', '/custom/disabled', '/system/user']
test('配置的路径名称图标生效；隐藏路由可访问但不出现在侧栏', () => {
  assert.deepEqual(buildNavigation(menus, paths), [{ path: '/custom', title: '配置目录', icon: 'ep:document', children: [
    { path: '/custom/members', title: '配置名称', icon: 'ep:key' }
  ] }])
  assert.deepEqual([...collectAccessiblePaths(menus, paths)], ['/custom/members', '/custom/details'])
  assert.deepEqual([...collectNoCachePaths(menus, paths)], ['/custom/members'])
})
test('不回退组件文件路径；空授权及未安装页面不能变成导航', () => {
  assert.deepEqual(buildNavigation(menus, ['/system/user']), [])
  assert.deepEqual([...collectAccessiblePaths([], paths)], [])
  assert.equal(collectAccessiblePaths(null, paths), null)
})
test('演示菜单也来自锚点契约，父关系由身份解析', () => {
  const result = createDefaultMenus({ menus: [
    { metaId: 'page', parentMetaId: 'group', type: 2, name: '页面', path: 'item' },
    { metaId: 'group', parentMetaId: null, type: 1, name: '目录', path: '/group' }
  ] })
  assert.equal(result[0].parentId, result[1].id)
  assert.equal(result[1].parentId, 0)
})
test('目录停用、环路与非法路径不会放行', () => {
  assert.deepEqual(buildNavigation([{ ...menus[0], status: 0 }], paths), [])
  assert.deepEqual(buildNavigation([{ id: 1, parentId: 1, path: '/loop', name: '环路' }], ['/loop']), [])
  assert.deepEqual(buildNavigation([{ id: 1, type: 2, path: '/a/../b', name: '非法' }], ['/a/../b']), [])
})

test('扁平记录与权限树的路径授权及缓存结果一致', () => {
  const flat = [{ ...menus[0], children: undefined }, ...menus[0].children.map((row) => ({ ...row, parentId: 1 }))]
  assert.deepEqual(buildNavigation(flat, paths), buildNavigation(menus, paths))
  assert.deepEqual(collectAccessiblePaths(flat, paths), collectAccessiblePaths(menus, paths))
  assert.deepEqual(collectNoCachePaths(flat, paths), collectNoCachePaths(menus, paths))
  assert.deepEqual([...collectAccessiblePaths([{ ...menus[0], status: 0 }], paths)], [])
})
