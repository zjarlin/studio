// 菜单表单的上级候选裁剪：编辑时把自己及整棵子树从候选里移除，避免提交后才被后端判成环。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withoutSubtree } from './tree.ts'

const menus = [
  {
    id: 1,
    name: '系统管理',
    children: [
      { id: 2, name: '用户管理', children: [] },
      { id: 3, name: '角色管理', children: [{ id: 4, name: '角色授权', children: [] }] }
    ]
  },
  { id: 5, name: '业务中心', children: [] }
]

const ids = (nodes) => nodes.flatMap((node) => [String(node.id), ...ids(node.children ?? [])])

test('编辑目录时排除自身与整棵子树', () => {
  const result = withoutSubtree(menus, 1)
  assert.deepEqual(ids(result).sort(), ['5'])
})

test('编辑叶子时只排除自己，兄弟与父级仍在候选里', () => {
  const result = withoutSubtree(menus, 3)
  const list = ids(result).sort()
  assert.ok(!list.includes('3'), '自己不该出现')
  assert.ok(!list.includes('4'), '自己的子树不该出现')
  assert.ok(list.includes('1') && list.includes('2') && list.includes('5'))
})

test('id 数字与字符串混用也能匹配', () => {
  const result = withoutSubtree([{ id: '7', name: 'X', children: [] }], 7)
  assert.deepEqual(result, [])
})

test('没有 id（新建）时原样返回', () => {
  assert.equal(withoutSubtree(menus, undefined), menus)
  assert.equal(withoutSubtree(menus, null), menus)
})
