import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  DEFAULT_RESOURCE_PARENT,
  ROOT_GROUP_ID,
  applyGroupToDefinition,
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

test('运行期资源只改 menu.parent，其余定义原样保留', () => {
  const before = JSON.stringify({
    code: 'iot_work_order',
    table: 'iot_work_order',
    option: { title: '工单', column: [{ prop: 'id', search: true }] },
    menu: { name: '工单', path: 'iot_work_order', sort: 3 }
  })
  const after = JSON.parse(applyGroupToDefinition(before, '运维'))
  assert.equal(after.menu.parent, '运维')
  // 排序、图标、路径一位都不能动：这不是元数据编辑器
  assert.equal(after.menu.sort, 3)
  assert.equal(after.menu.path, 'iot_work_order')
  assert.deepEqual(after.option, JSON.parse(before).option)
})

test('传空名等于摘掉 parent，回到缺省目录', () => {
  const before = JSON.stringify({ code: 'x', menu: { name: 'X', parent: '运维' } })
  const after = JSON.parse(applyGroupToDefinition(before, '   '))
  assert.equal('parent' in after.menu, false)
  assert.equal(after.menu.name, 'X')
})

test('没有 menu 的定义补一个，坏 JSON 明确报错', () => {
  const after = JSON.parse(applyGroupToDefinition('{"code":"x"}', DEFAULT_RESOURCE_PARENT))
  assert.deepEqual(after.menu, { parent: DEFAULT_RESOURCE_PARENT })
  assert.throws(() => applyGroupToDefinition('[]', 'ops'), /不是对象/)
  assert.throws(() => applyGroupToDefinition('{oops', 'ops'), /不是合法 JSON/)
  assert.throws(() => applyGroupToDefinition('', 'ops'), /为空/)
})

test('保留字：主类目用字符串 sentinel，不与数字主键相撞', () => {
  assert.equal(ROOT_GROUP_ID, 'root')
})
