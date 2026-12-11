// 菜单搜索的纯判定：**只索引叶子项**、目录名参与匹配、多关键词与大小写不敏感。
//
// 这段曾经在 `src/components/NavigationMenu/search.test.mjs`（与源码同目录），
// 2026-11-10 的 `8bc8a307`（提交信息是「新增 SVG 相关单元测试」）把它一起删掉了 ——
// 于是「搜索框能不能找到二级菜单」这件事只剩一份组件源码，没有任何回归网。
// 按本仓「测试不与源码同目录」的规定放回 `tests/`，glob 由 `test:navigation` 直接覆盖。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createNavigationSearchEntries,
  filterNavigationEntries
} from '../frontend/components/navigation-menu/search.mjs'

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

test('只返回可选择菜单，保留祖先名称、外链与输入数据', () => {
  const original = structuredClone(items)
  const entries = createNavigationSearchEntries(items)
  assert.equal(entries.length, 4)
  assert.deepEqual(entries[0], {
    id: '/system/users',
    label: '用户管理',
    breadcrumb: '系统管理 / 用户管理'
  })
  assert.equal(entries[3].id, 'https://example.test/Guide?q=API#start')
  assert.deepEqual(items, original, '派生搜索结果不能原地改写菜单树')
})

test('支持中文、大小写不敏感路径、上级目录及多个关键词', () => {
  const entries = createNavigationSearchEntries(items)
  assert.equal(filterNavigationEntries(entries, '设备')[0].id, '/devices')
  assert.equal(filterNavigationEntries(entries, '  USERS ')[0].id, '/system/users')
  assert.equal(filterNavigationEntries(entries, '系统管理').length, 2)
  assert.equal(filterNavigationEntries(entries, '系统 角色')[0].id, '/system/roles')
  assert.equal(filterNavigationEntries(entries, 'api guide')[0].label, 'API 文档')
})

test('空查询恢复菜单，无匹配和能力菜单为空时返回空列表', () => {
  const entries = createNavigationSearchEntries(items)
  assert.deepEqual(filterNavigationEntries(entries, ' \t '), entries)
  assert.deepEqual(filterNavigationEntries(entries, '不存在'), [])
  assert.deepEqual(createNavigationSearchEntries([]), [])
})

test('目录本身不参与选择：它只在面包屑里出现，避免把目录路径 push 成 404', () => {
  const entries = createNavigationSearchEntries(items)
  assert.equal(
    entries.some((entry) => entry.id === '/system'),
    false,
    '目录节点（有 children）不应成为可选结果'
  )
})
