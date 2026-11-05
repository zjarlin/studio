import assert from 'node:assert/strict'
import test from 'node:test'
import { createNavigationSearchEntries, filterNavigationEntries } from './search.mjs'

const items = [
  {
    id: '/system',
    label: '系统管理',
    children: [
      { id: '/system/users', label: '用户管理' },
      { id: '/system/roles', label: '角色管理' }
    ]
  },
  { id: '/devices', label: '设备管理' },
  { id: 'https://example.test/Guide?q=API#start', label: 'API 文档' }
]

test('仅返回可选择菜单，保留祖先名称、外链与输入数据', () => {
  const original = structuredClone(items)
  const entries = createNavigationSearchEntries(items)
  assert.equal(entries.length, 4)
  assert.deepEqual(entries[0], {
    id: '/system/users',
    label: '用户管理',
    breadcrumb: '系统管理 / 用户管理'
  })
  assert.equal(entries[3].id, 'https://example.test/Guide?q=API#start')
  assert.deepEqual(items, original)
})

test('支持中文、大小写不敏感路径、上级目录及多个关键词', () => {
  const entries = createNavigationSearchEntries(items)
  assert.equal(filterNavigationEntries(entries, '设备')[0].id, '/devices')
  assert.equal(filterNavigationEntries(entries, '  USERS ')[0].id, '/system/users')
  assert.equal(filterNavigationEntries(entries, '系统管理').length, 2)
  assert.equal(filterNavigationEntries(entries, '系统 角色')[0].id, '/system/roles')
  assert.equal(filterNavigationEntries(entries, 'api guide')[0].label, 'API 文档')
})

test('空查询恢复菜单，无匹配和权限菜单为空时返回空列表', () => {
  const entries = createNavigationSearchEntries(items)
  assert.deepEqual(filterNavigationEntries(entries, ' \t '), entries)
  assert.deepEqual(filterNavigationEntries(entries, '不存在'), [])
  assert.deepEqual(createNavigationSearchEntries([]), [])
})
