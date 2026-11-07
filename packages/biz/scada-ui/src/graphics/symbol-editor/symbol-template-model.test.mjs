import assert from 'node:assert/strict'
import test from 'node:test'
import {
  STARTER_TEMPLATE,
  guessParameter,
  parameterScope,
  symbolContentFromTemplate,
  templateParameters,
  templateParts,
  templateStateFromContent
} from './symbol-template-model.mjs'

test('模板变量自动成为参数，已有参数保留用户改过的值', () => {
  const first = templateParameters(STARTER_TEMPLATE)
  assert.deepEqual(first.map((item) => item.name), ['level', 'label'])
  assert.equal(first[0].type, 'number')
  assert.equal(first[1].type, 'string')

  const edited = [
    { name: 'level', type: 'number', value: 72 },
    { name: 'label', type: 'string', value: '1# 泵' }
  ]
  const next = templateParameters('<rect :width="level"/><text>{{ label }}</text>', edited)
  assert.deepEqual(next, edited)
})

test('参数值参与求值，越界按表达式原样计算', () => {
  const parameters = [
    { name: 'level', type: 'number', value: 50 },
    { name: 'label', type: 'string', value: '泵' }
  ]
  const parts = templateParts(STARTER_TEMPLATE, parameters)
  assert.equal(parts.length, 4)
  assert.ok(parts[2].d.startsWith('M29 88H59'), parts[2].d)
  assert.equal(parts[2].fill, 'accent')
  assert.equal(parts[3].text, '泵')
})

test('类型猜测只影响新参数，不改写存量', () => {
  assert.deepEqual(guessParameter('label'), { type: 'string', value: '' })
  assert.deepEqual(guessParameter('isAlarm'), { type: 'boolean', value: false })
  assert.deepEqual(guessParameter('level'), { type: 'number', value: 0 })
})

test('保存内容带 template 与参数，parts 用于图库静态展示', () => {
  const content = symbolContentFromTemplate({
    category: '项目图库',
    source: STARTER_TEMPLATE,
    parameters: [
      { name: 'level', type: 'number', value: 90 },
      { name: 'label', type: 'string', value: '2# 泵' }
    ],
    ports: [{ id: 'out', x: 120, y: 64 }]
  })
  assert.equal(content.category, '项目图库')
  assert.equal(content.parts.length, 4)
  assert.equal(content.template.parameters[0].value, 90)
  assert.equal(content.ports[0].id, 'out')
})

test('非调色板色值在保存前被拒绝', () => {
  assert.throws(
    () => symbolContentFromTemplate({ category: 'c', source: '<rect width="1" height="1" fill="#ff0000"/>', parameters: [] }),
    /调色板/
  )
})

test('空模板与语法错误都有明确信息', () => {
  assert.throws(() => symbolContentFromTemplate({ category: 'c', source: '', parameters: [] }), /没有生成任何部件/)
  assert.throws(() => templateParts('<g><rect', []), /没有闭合/)
})

test('从存量 content 还原编辑器状态', () => {
  assert.deepEqual(templateStateFromContent({}), { source: '', parameters: [] })
  assert.deepEqual(
    templateStateFromContent({ template: { source: '<rect/>', parameters: [{ name: 'a', type: 'number', value: 1 }] } }),
    { source: '<rect/>', parameters: [{ name: 'a', type: 'number', value: 1 }] }
  )
})

test('参数作用域只包含声明过的名字', () => {
  assert.deepEqual(parameterScope([{ name: 'a', type: 'number', value: 1 }]), { a: 1 })
})
