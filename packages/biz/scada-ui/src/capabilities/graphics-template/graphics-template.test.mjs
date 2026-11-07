import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bumpTemplate,
  defineTemplate,
  instantiate,
  overrideInstance,
  renderElements,
  resolve,
  resolveAll
} from './graphics-template.mjs'

// 白皮书 §5.7.9 对象复用：图元构成与逻辑相同、只有关联变量不同的对象，用图形模板复用。
const pumpTemplate = () =>
  defineTemplate({
    id: 'pump',
    name: '泵',
    slots: [
      { name: 'tag', label: '位号' },
      { name: 'state', label: '状态' }
    ],
    elements: [
      { key: 'body', shape: 'circle', fill: '#0099ff', text: '${tag}' },
      { key: 'label', shape: 'text', text: '${tag} 状态 ${state}' }
    ]
  })

test('defineTemplate 规范化槽位与图元', () => {
  const template = defineTemplate({ id: 't', slots: ['tag'], elements: [{ key: 'a', text: '[${tag}]' }] })
  assert.equal(template.id, 't')
  assert.deepEqual(template.slots, [{ name: 'tag', label: 'tag' }])
  assert.equal(template.elements[0].key, 'a')
})

test('defineTemplate 拒绝空 id 与非法槽位名', () => {
  assert.throws(() => defineTemplate({ id: '  ', elements: [] }), /缺少 id/)
  assert.throws(() => defineTemplate({ id: 't', slots: ['1bad'], elements: [] }), /非法模板槽位名/)
  assert.throws(() => defineTemplate({ id: 't', elements: [{ text: 'x' }] }), /缺少 key/)
})

test('instantiate 要求绑定全部槽位并拒绝未声明的槽位', () => {
  const template = pumpTemplate()
  const instance = instantiate(template, { tag: 'P101', state: '运行' }, { id: 'v1:p1', name: 'P101' })
  assert.equal(instance.templateId, 'pump')
  assert.equal(instance.name, 'P101')
  assert.deepEqual(instance.bindings, { tag: 'P101', state: '运行' })
  assert.throws(() => instantiate(template, { tag: 'P101' }), /缺少模板槽位绑定：state/)
  assert.throws(() => instantiate(template, { tag: 'a', state: 'b', extra: 'c' }), /未声明的模板槽位：extra/)
})

test('renderElements 用绑定替换占位符', () => {
  const template = pumpTemplate()
  const instance = instantiate(template, { tag: 'P101', state: '运行' })
  const elements = renderElements(template, instance)
  assert.equal(elements[0].text, 'P101')
  assert.equal(elements[1].text, 'P101 状态 运行')
  assert.equal(elements[0].fill, '#0099ff')
})

test('renderElements 遇未绑定槽位报错而非静默留空', () => {
  const template = pumpTemplate()
  const broken = { ...instantiate(template, { tag: 'P101', state: '运行' }), bindings: { tag: 'P101' } }
  assert.throws(() => renderElements(template, broken), /未绑定的模板槽位：state/)
})

test('null 绑定渲染为空串，不影响其它槽位', () => {
  const template = pumpTemplate()
  const instance = instantiate(template, { tag: 'P101', state: null })
  assert.equal(renderElements(template, instance)[1].text, 'P101 状态 ')
})

test('修改模板后所有实例自动更新（复用核心）', () => {
  const template = pumpTemplate()
  const a = instantiate(template, { tag: 'P101', state: '运行' }, { id: 'a' })
  const b = instantiate(template, { tag: 'P102', state: '停止' }, { id: 'b' })
  // 模板把「状态」文案改成「工况」，并升版。
  const next = bumpTemplate(template, {
    elements: [
      { key: 'body', shape: 'circle', fill: '#0099ff', text: '${tag}' },
      { key: 'label', shape: 'text', text: '${tag} 工况 ${state}' }
    ]
  })
  assert.equal(next.version, 2)
  const resolved = resolveAll([next], [a, b])
  assert.deepEqual(
    resolved.map((item) => item.elements[1].text),
    ['P101 工况 运行', 'P102 工况 停止']
  )
  assert.ok(resolved.every((item) => item.stale), '实例版本落后于模板应标记 stale')
})

test('实例局部覆盖不脱离模板结构，其余字段随模板刷新', () => {
  const template = pumpTemplate()
  const instance = overrideInstance(instantiate(template, { tag: 'P101', state: '运行' }, { id: 'a', name: 'P101' }), {
    elements: { body: { fill: '#ff0000' } }
  })
  const resolved = resolve(template, instance)
  assert.equal(resolved.elements[0].fill, '#ff0000', '覆盖字段保持实例值')
  assert.equal(resolved.elements[1].text, 'P101 状态 运行', '未覆盖字段取模板值')
  // 模板换色后，被覆盖的 body 不跟随，label 跟随文本变化。
  const next = bumpTemplate(template, {
    elements: [
      { key: 'body', shape: 'circle', fill: '#00ff00', text: '${tag}' },
      { key: 'label', shape: 'text', text: '${tag}/${state}' }
    ]
  })
  const after = resolve(next, instance)
  assert.equal(after.elements[0].fill, '#ff0000')
  assert.equal(after.elements[1].text, 'P101/运行')
})

test('overrideInstance 覆盖名称后不随模板改名', () => {
  const template = pumpTemplate()
  const instance = overrideInstance(instantiate(template, { tag: 'P101', state: '运行' }, { id: 'a', name: 'P101' }), {
    name: '自定义泵'
  })
  assert.equal(resolve(bumpTemplate(template, { name: '离心泵' }), instance).name, '自定义泵')
})

test('resolveAll 对引用缺失模板的实例报错', () => {
  const template = pumpTemplate()
  const instance = instantiate(template, { tag: 'P101', state: '运行' })
  assert.throws(() => resolveAll([], [instance]), /图形模板不存在：pump/)
})

test('同一模板可实例化多个对象，各自绑定不同变量', () => {
  const template = pumpTemplate()
  const instances = ['P101', 'P102', 'P103'].map((tag) =>
    instantiate(template, { tag, state: '运行' }, { id: tag, name: tag })
  )
  const resolved = resolveAll([template], instances)
  assert.equal(resolved.length, 3)
  assert.deepEqual(
    resolved.map((item) => item.elements[0].text),
    ['P101', 'P102', 'P103']
  )
})
