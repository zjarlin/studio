import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeVisibleWhen,
  matchesVisibleWhen,
  createRuntimeState,
  createFormStore
} from '../frontend/graphics/runtime-state.mjs'

// 显隐判定是画面里唯一决定「这个图元画不画」的入口。表单来源（source: 'form'）
// 是后加的取值处，判据是「旧文档逐字节不变」：state 来源归一化后不能凭空多出
// `source` 键，否则存回去的资产会被下游编辑器当成新格式。
//
// 表单键用「图元 id#字段名」而不是点号：节点 id 允许连字符与中文，真实资产里
// 带点号的 id 也存在，用点号拆分会把 id 自己的点当成字段边界。

test('旧条件归一化后不带 source 键（保持旧文档逐字节不变）', () => {
  const normalized = normalizeVisibleWhen({ key: 'dialog.open', operator: 'truthy' })
  assert.deepEqual(normalized, { key: 'dialog.open', operator: 'truthy' })
  assert.equal(Object.hasOwn(normalized, 'source'), false)
  // 显式写 state 也不该回写这个字段。
  assert.deepEqual(
    normalizeVisibleWhen({ source: 'state', key: 'dialog.open', operator: 'truthy' }),
    { key: 'dialog.open', operator: 'truthy' }
  )
})

test('缺省 operator 仍是 eq，旧文档的求值结果一致', () => {
  const legacy = normalizeVisibleWhen({ key: 'mode', value: 'auto' })
  assert.deepEqual(legacy, { key: 'mode', operator: 'eq', value: 'auto' })
  assert.equal(matchesVisibleWhen(legacy, { mode: 'auto' }), true)
  assert.equal(matchesVisibleWhen(legacy, { mode: 'manual' }), false)
})

test('form 来源读「图元 id#字段名」，值表与表单条目两种快照都认', () => {
  const condition = normalizeVisibleWhen({
    source: 'form',
    key: 'form1#status',
    operator: 'eq',
    value: 'ONLINE'
  })
  assert.deepEqual(condition, {
    source: 'form',
    key: 'form1#status',
    operator: 'eq',
    value: 'ONLINE'
  })
  // 直接给值表
  assert.equal(matchesVisibleWhen(condition, {}, { form1: { status: 'ONLINE' } }), true)
  assert.equal(matchesVisibleWhen(condition, {}, { form1: { status: 'OFFLINE' } }), false)
  // 给整条表单条目
  assert.equal(
    matchesVisibleWhen(condition, {}, { form1: { values: { status: 'ONLINE' }, dirty: true } }),
    true
  )
  assert.equal(
    matchesVisibleWhen(condition, {}, { form1: { values: { status: 'OFFLINE' } } }),
    false
  )
})

test('字段缺失按未设置处理：ne 成立、eq 不成立', () => {
  const ne = normalizeVisibleWhen({ source: 'form', key: 'form1#missing', operator: 'ne', value: 'x' })
  const eq = normalizeVisibleWhen({ source: 'form', key: 'form1#missing', operator: 'eq', value: 'x' })
  assert.equal(matchesVisibleWhen(ne, {}, { form1: { status: 'ONLINE' } }), true)
  assert.equal(matchesVisibleWhen(eq, {}, { form1: { status: 'ONLINE' } }), false)
  // 图元整个不在快照里也按未设置处理，不抛异常。
  assert.equal(matchesVisibleWhen(ne, {}, {}), true)
  assert.equal(matchesVisibleWhen(ne, {}, undefined), true)
})

test('source=form 时完全不读画面状态总线', () => {
  const condition = normalizeVisibleWhen({
    source: 'form',
    key: 'form1#status',
    operator: 'eq',
    value: 'ONLINE'
  })
  // 状态总线里恰好有同名键也不能串台。
  assert.equal(matchesVisibleWhen(condition, { 'form1#status': 'ONLINE' }, {}), false)
})

test('比较值不是标量时归一化报错，不退化成字符串或 JSON 文本', () => {
  assert.throws(
    () => normalizeVisibleWhen({ source: 'form', key: 'form1#tags', operator: 'eq', value: ['a', 'b'] }),
    /状态值只接受布尔、数值、文本或 null/
  )
  assert.throws(
    () => normalizeVisibleWhen({ source: 'form', key: 'form1#tags', operator: 'eq', value: { a: 1 } }),
    /状态值只接受布尔、数值、文本或 null/
  )
})

test('非法表单键在归一化期报错', () => {
  const invalid = [
    'form1', // 没有井号
    '#status', // 缺图元 id
    'form1#', // 缺字段名
    'form1#1status', // 字段名不能以数字开头
    'form\u0001#status', // 图元 id 不允许控制字符
    'x'.repeat(121) + '#status' // 图元 id 超过 120 位
  ]
  for (const key of invalid) {
    assert.throws(
      () => normalizeVisibleWhen({ source: 'form', key, operator: 'truthy' }),
      /表单取值键需写成「图元 id#字段名」/,
      `应拒绝 ${JSON.stringify(key)}`
    )
  }
})

test('form 来源的合法键边界：中文与连字符 id、点号字段名都放行', () => {
  for (const key of ['泵-1#pump.pressure', 'form1#bad-field', 'node.2#_x9']) {
    assert.equal(normalizeVisibleWhen({ source: 'form', key, operator: 'truthy' }).key, key)
  }
})

test('source 取值超出白名单时报错', () => {
  assert.throws(
    () => normalizeVisibleWhen({ source: 'device', key: 'x', operator: 'truthy' }),
    /显示条件的取值来源不支持/
  )
})

test('运行态状态表：写入去重、批量合并与清空', () => {
  const state = createRuntimeState()
  assert.equal(state.set('a', 1), true)
  assert.equal(state.set('a', 1), false)
  assert.equal(state.merge({ a: 1, b: 'x' }), true)
  assert.deepEqual(state.get(), { a: 1, b: 'x' })
  assert.equal(state.toggle('flag'), true)
  assert.equal(state.get().flag, true)
  state.clear()
  assert.deepEqual(state.get(), {})
})

test('表单仓库：整份快照可直接给显隐求值，切画面清空', () => {
  const store = createFormStore()
  const condition = normalizeVisibleWhen({
    source: 'form',
    key: 'form1#status',
    operator: 'eq',
    value: 'ONLINE'
  })
  assert.equal(matchesVisibleWhen(condition, {}, store.get()), false)
  assert.equal(store.setField('form1', 'status', 'ONLINE'), true)
  assert.equal(matchesVisibleWhen(condition, {}, store.get()), true)
  assert.deepEqual(store.get().form1.values, { status: 'ONLINE' })
  assert.equal(store.get().form1.dirty, true)
  assert.equal(store.get().form1.revision, 1)
  // 同值重写不产生新修订，宿主可以据此跳过一次重画。
  assert.equal(store.setField('form1', 'status', 'ONLINE'), false)
  assert.equal(store.get().form1.revision, 1)
  store.clear()
  assert.deepEqual(store.get(), {})
  assert.equal(matchesVisibleWhen(condition, {}, store.get()), false)
})

test('表单仓库：批量写入只更新有变化的字段，数组值原样保留', () => {
  const store = createFormStore()
  assert.equal(store.merge('form1', { status: 'ONLINE', tags: ['a', 'b'] }), true)
  assert.deepEqual(store.get().form1.values, { status: 'ONLINE', tags: ['a', 'b'] })
  assert.equal(store.merge('form1', { status: 'ONLINE' }), false)
  assert.equal(store.get().form1.revision, 1)
  assert.equal(store.merge('form1', { status: 'OFFLINE' }), true)
  assert.equal(store.get().form1.revision, 2)
})

test('表单仓库：非法字段名与超限值在写入期报错', () => {
  const store = createFormStore()
  assert.throws(() => store.setField('form1', '1st', 1), /表单字段名/)
  assert.throws(() => store.setField('form1', 'a b', 1), /表单字段名/)
  assert.throws(() => store.setField('', 'status', 1), /表单图元 id/)
  assert.throws(() => store.setField('form1', 'status', 'x'.repeat(10001)), /超过 10000 字符/)
  const circular = {}
  circular.self = circular
  assert.throws(() => store.setField('form1', 'status', circular), /可序列化的 JSON/)
})

test('表单仓库：重置单条与错误文案只影响目标图元', () => {
  const store = createFormStore()
  store.setField('form1', 'status', 'ONLINE')
  store.setField('form2', 'status', 'OFFLINE')
  store.setErrors('form1', ['必填'])
  assert.deepEqual(store.get().form1.errors, ['必填'])
  store.reset('form1')
  assert.equal(store.get().form1, undefined)
  assert.equal(store.get().form2.values.status, 'OFFLINE')
})
