import { expect, test } from 'bun:test'
import {
  applyViewOverrides, filterViewPermissions, filterViewTree, pageIdsOf, viewTreeOf,
} from '../../frontend/plugins/views/model.ts'

const entries = [
  { id: 'scada', title: '画面工作台', icon: 'ep:monitor', menu: { order: 1 }, mount() {} },
  { id: 'lc_system_role', title: '角色管理', icon: 'ep:user', menu: { parentName: ['系统管理', '组织与权限'], order: 21, permission: 'system:role:read' }, mount() {} },
  { id: 'lc_dict', title: '字典管理', icon: 'ep:collection', menu: { parentName: ['系统管理', '平台配置'], order: 30 }, mount() {} },
  { id: 'loose', title: '散页', menu: { parentName: '系统管理', order: 40 }, mount() {} },
]

test('视图覆盖修改名称、图标、排序、导航栏显示与权限标识', () => {
  const next = applyViewOverrides(entries, {
    lc_system_role: { viewId: 'lc_system_role', name: '角色', icon: 'ep:avatar', sort: 2, hidden: true, permission: 'role:manage' },
  })
  expect(next[1]).toMatchObject({ title: '角色', icon: 'ep:avatar', menu: { order: 2, hidden: true, permission: 'role:manage' } })
  expect(next[0]).toEqual(entries[0])
})

test('角色视图权限：未配置不限制，配置后按视图编码过滤', () => {
  expect(filterViewPermissions(entries, null)).toHaveLength(4)
  expect(filterViewPermissions(entries, undefined)).toHaveLength(4)
  expect(filterViewPermissions(entries, ['scada']).map(item => item.id)).toEqual(['scada'])
  expect(filterViewPermissions(entries, []).map(item => item.id)).toEqual([])
})

test('视图树按目录分组，支持搜索、勾选页编码与全部页清单', () => {
  const tree = viewTreeOf(entries, {})
  expect(tree.map(item => item.name)).toEqual(['画面工作台', '系统管理'])
  expect(tree[1].children.map(item => item.name)).toEqual(['组织与权限', '平台配置', '散页'])
  expect(pageIdsOf(tree)).toEqual(['scada', 'lc_system_role', 'lc_dict', 'loose'])
  const filtered = filterViewTree(tree, '角色')
  expect(filtered.map(item => item.name)).toEqual(['系统管理'])
  expect(filtered[0].children[0].children.map(item => item.name)).toEqual(['角色管理'])
})
