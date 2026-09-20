import test from 'node:test'
import assert from 'node:assert/strict'
import { buildNavigation, createDefaultMenus, pageMetadata } from './catalog.mjs'

const availablePaths = Object.keys(pageMetadata)
const leaves = (items) => items.flatMap((item) => (item.children ? leaves(item.children) : [item]))

test('首页、系统、基础设施和示例使用完整菜单，隐藏详情不进入导航', () => {
  const menus = createDefaultMenus()
  const navigation = buildNavigation(menus, availablePaths)
  assert.equal(menus.length, 19)
  assert.deepEqual(
    navigation.map((item) => item.path),
    ['/home', '/system', '/infra', '/examples']
  )
  assert.deepEqual(
    navigation.slice(1).map((item) => item.children.length),
    [8, 5, 2]
  )
  assert.deepEqual(
    leaves(navigation)
      .map((item) => item.path)
      .sort(),
    Object.entries(pageMetadata)
      .filter(([, value]) => !value.hidden)
      .map(([path]) => path)
      .sort()
  )
  assert.equal(menus.find((menu) => menu.id === 1).path, '/system')
  assert.equal(menus.find((menu) => menu.id === 2).path, 'user')
  assert.equal(menus.find((menu) => menu.id === 3).path, 'role')
  assert.equal(menus.find((menu) => menu.id === 4).path, '/infra')
  menus[0].name = '新的名称'
  assert.equal(createDefaultMenus()[0].name, '首页')
})

test('导航使用编辑后的名称、图标、排序和路径，过滤隐藏、停用、按钮与未注册页面', () => {
  const menus = createDefaultMenus()
  Object.assign(
    menus.find((menu) => menu.id === 2),
    { name: '成员', icon: 'ep:key', sort: 9 }
  )
  menus.find((menu) => menu.id === 3).sort = 0
  menus.find((menu) => menu.id === 5).visible = false
  menus.find((menu) => menu.id === 4).status = 0
  menus.find((menu) => menu.id === 6).type = 3
  menus.find((menu) => menu.id === 7).path = 'unregistered'
  menus.find((menu) => menu.id === 8).path = '/custom-posts'
  const navigation = buildNavigation(menus, [...availablePaths, '/custom-posts'])
  assert.deepEqual(
    navigation.map((item) => item.path),
    ['/system', '/examples']
  )
  const system = navigation[0].children
  assert.equal(system[0].path, '/system/role')
  assert.deepEqual(system.at(-1), { path: '/system/user', title: '成员', icon: 'ep:key' })
  assert.ok(system.some((item) => item.path === '/custom-posts'))
  assert.ok(!system.some((item) => ['/system/menu', '/system/unregistered'].includes(item.path)))
})

test('权限接口嵌套菜单可导航，孤立记录、环路和空目录不会出现', () => {
  const menus = [
    {
      id: 1,
      name: '系统',
      path: '/system',
      children: [
        { id: 2, name: '用户', path: 'user', sort: 2 },
        { id: 3, name: '角色', path: 'role', sort: 1 }
      ]
    },
    { id: 4, name: '空目录', path: '/empty', type: 1 },
    { id: 5, name: '孤立', path: '/home', parentId: 99 },
    { id: 6, name: '环路一', path: '/loop', parentId: 7 },
    { id: 7, name: '环路二', path: '/loop-again', parentId: 6 }
  ]
  const navigation = buildNavigation(menus, availablePaths)
  assert.deepEqual(
    navigation.map((item) => item.path),
    ['/system']
  )
  assert.deepEqual(
    navigation[0].children.map((item) => item.path),
    ['/system/role', '/system/user']
  )
})
