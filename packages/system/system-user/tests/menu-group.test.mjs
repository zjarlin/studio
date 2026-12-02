import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  DEFAULT_RESOURCE_PARENT,
  ROOT_GROUP_ID,
  absoluteMenuPath,
  applyGroupToDefinition,
  directoryTreeOf,
  groupPathError,
  toRootPath
} from '../frontend/components/sidebar-menu-host/menu-group.mjs'

test('分组地址只认字母开头的一段', () => {
  assert.equal(groupPathError('maintenance'), null)
  assert.equal(groupPathError('  ops-2 '), null)
  // 带 / 的会被拼成多级根路径，与「一个分组 = 一个根目录」不符
  assert.match(groupPathError('infra/ops'), /只能是一段/)
  assert.match(groupPathError(''), /请填写/)
  assert.match(groupPathError('2ops'), /以字母开头/)
  assert.match(groupPathError('ops?x=1'), /不能包含/)
  assert.match(groupPathError('运维'), /以字母开头/)
})

test('分组地址补前导斜杠，且不会叠出双斜杠', () => {
  assert.equal(toRootPath('maintenance'), '/maintenance')
  assert.equal(toRootPath('/maintenance'), '/maintenance')
  assert.equal(toRootPath('///ops'), '/ops')
})

// 上级只认绝对路径（2026-12-01）。旧实现写的是目录中文名，两个实测缺陷：
// 目录改名后所有资源掉回缺省目录；找不到目录时自建占位、path 取第一个遍历到的
// 资源编码，同一份登记换个顺序就换一套 URL。
test('运行期资源写 menu.parentPath，其余定义原样保留', () => {
  const before = JSON.stringify({
    code: 'iot_work_order',
    table: 'iot_work_order',
    option: { title: '工单', column: [{ prop: 'id', search: true }] },
    menu: { name: '工单', path: 'iot_work_order', sort: 3 }
  })
  const after = JSON.parse(applyGroupToDefinition(before, '/infra'))
  assert.equal(after.menu.parentPath, '/infra')
  // 排序、图标、路径一位都不能动：这不是元数据编辑器
  assert.equal(after.menu.sort, 3)
  assert.equal(after.menu.path, 'iot_work_order')
  assert.deepEqual(after.option, JSON.parse(before).option)
})

// 旧键必须在写侧被清掉：后端对 `menu.parent` 已回 400（「请改写成 parentPath」），
// 不清的话「移入分组」会提交一份存不进去的定义，而错误直到保存才出现。
test('移入分组时清掉退役的 menu.parent', () => {
  const before = JSON.stringify({ code: 'x', menu: { name: 'X', parent: '基础设施' } })
  const after = JSON.parse(applyGroupToDefinition(before, '/infra'))
  assert.equal('parent' in after.menu, false)
  assert.equal(after.menu.parentPath, '/infra')
})

test('传空路径等于摘掉 parentPath，回到顶层', () => {
  const before = JSON.stringify({ code: 'x', menu: { name: 'X', parentPath: '/infra' } })
  const after = JSON.parse(applyGroupToDefinition(before, '   '))
  assert.equal('parentPath' in after.menu, false)
  assert.equal(after.menu.name, 'X')
})

test('没有 menu 的定义补一个，坏 JSON 明确报错', () => {
  const after = JSON.parse(applyGroupToDefinition('{"code":"x"}', '/infra'))
  assert.deepEqual(after.menu, { parentPath: '/infra' })
  // 不分组 = 顶层，不是「挂到某个默认目录」：DEFAULT_RESOURCE_PARENT 是空串。
  assert.equal(DEFAULT_RESOURCE_PARENT, '')
  assert.deepEqual(JSON.parse(applyGroupToDefinition('{"code":"x"}', DEFAULT_RESOURCE_PARENT)).menu, {})
  assert.throws(() => applyGroupToDefinition('[]', '/infra'), /不是对象/)
  assert.throws(() => applyGroupToDefinition('{oops', '/infra'), /不是合法 JSON/)
  assert.throws(() => applyGroupToDefinition('', '/infra'), /为空/)
})

test('保留字：主类目用字符串 sentinel，不与数字主键相撞', () => {
  assert.equal(ROOT_GROUP_ID, 'root')
})

// 「当前挂在哪」与「要挂到哪」必须同一坐标系：目录行算绝对路径、
// 资源定义存绝对路径。两处各写一份拼法，只差一个尾斜杠就对不上，
// 症状是「分组保存成功、侧栏没动」。
test('目录行的绝对路径逐级拼接，父级缺失按顶层处理', () => {
  const rows = new Map([
    ['2', { id: 2, path: '/infra', parentId: 0 }],
    ['3', { id: 3, path: 'ops', parentId: 2 }],
    ['4', { id: 4, path: 'monitor', parentId: 3 }]
  ])
  assert.equal(absoluteMenuPath(rows, rows.get('4')), '/infra/ops/monitor')
  // 父级 `parentId` 指向不存在的行：只拼自己能拼的那段，不抛错
  const orphan = new Map([['9', { id: 9, path: 'x', parentId: 404 }]])
  assert.equal(absoluteMenuPath(orphan, orphan.get('9')), '/x')
  // 成环不挂死
  const cyclic = new Map([
    ['1', { id: 1, path: 'a', parentId: 2 }],
    ['2', { id: 2, path: 'b', parentId: 1 }]
  ])
  assert.equal(absoluteMenuPath(cyclic, cyclic.get('1')), '/b/a')
})

test('候选树只收目录，父级不是目录的行提升为根', () => {
  const rows = [
    { id: 1, name: '基础设施', type: 1, path: '/infra', parentId: 0 },
    { id: 2, name: '运维', type: 1, path: 'ops', parentId: 1 },
    { id: 3, name: '工单', type: 2, path: 'order', parentId: 2 },
    // 父级是页面行：不能把它当容器，否则这一支在候选树里消失
    { id: 4, name: '挂在页面下的目录', type: 1, path: 'odd', parentId: 3 }
  ]
  const tree = directoryTreeOf(rows)
  assert.deepEqual(tree.map((node) => node.name), ['基础设施', '挂在页面下的目录'])
  assert.deepEqual(tree[0].children, [{ id: 2, name: '运维', path: '/infra/ops' }])
  // 路径仍按完整父链拼（与导航一致）：它在候选树里被提升为根只是为了能选到，
  // 挂进去之后侧栏层级仍由 `parent_id` 决定。
  assert.equal(tree[1].path, '/infra/ops/order/odd')
})
