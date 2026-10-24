import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerPlugins, unregisterPlugin } from './registry.mjs'
import { normalizeSymbolConfig, normalizePropertyValue, resolveListLimit } from './config.mjs'

// 列表属性（kind === 'list'）的配置归一化：确保配置面板写出的每一项都满足 itemSchema。
const LIST_PLUGIN = {
  id: 'test-list-plugin',
  symbols: [
    {
      id: 'test-list-widget',
      category: 'test',
      width: 10,
      height: 10,
      parts: [{ id: 'frame', d: 'M 0 0 H 10 V 10 H 0 Z' }],
      ports: [],
      properties: [
        { key: 'title', label: '标题', kind: 'text', default: '默认标题' },
        {
          key: 'fields',
          label: '字段',
          kind: 'list',
          default: [],
          itemSchema: [
            { key: 'key', label: '键', kind: 'text', default: '' },
            { key: 'nodeId', label: '标识', kind: 'id', default: '' },
            { key: 'width', label: '宽度', kind: 'number', default: 0 },
            {
              key: 'options',
              label: '选项',
              kind: 'list',
              default: [],
              itemSchema: [{ key: 'value', label: '值', kind: 'text', default: '' }]
            }
          ]
        },
        { key: 'limited', label: '限量', kind: 'list', default: [], maxItems: 2, itemSchema: [{ key: 'k', label: '键', kind: 'text', default: '' }] },
        {
          key: 'mapping',
          label: '映射',
          kind: 'list',
          default: [],
          objectEntry: ['key', 'value'],
          itemSchema: [
            { key: 'key', label: '键', kind: 'text', default: '' },
            { key: 'value', label: '值', kind: 'text', default: '' }
          ]
        }
      ]
    }
  ]
}

registerPlugins(LIST_PLUGIN)
test.after(() => unregisterPlugin(LIST_PLUGIN.id))

test('列表配置只保留 itemSchema 字段并补默认值', () => {
  const config = normalizeSymbolConfig('test-list-widget', {
    fields: [{ key: 'name', width: 120, junk: '丢弃', options: [{ value: 'a', extra: 1 }] }]
  })
  assert.deepEqual(config.fields, [
    { key: 'name', nodeId: '', width: 120, options: [{ value: 'a' }] }
  ])
  // 未配置属性按默认值补齐，空列表保持空列表。
  assert.equal(config.title, '默认标题')
  assert.deepEqual(config.limited, [])
})

test('列表项的缺失字段按 itemSchema 默认值补齐', () => {
  const config = normalizeSymbolConfig('test-list-widget', { fields: [{ key: 'only' }] })
  assert.deepEqual(config.fields[0], { key: 'only', nodeId: '', width: 0, options: [] })
})

test('列表属性拒绝非数组、类型不符与超限', () => {
  assert.throws(() => normalizeSymbolConfig('test-list-widget', { fields: 'nope' }), /属性值不合法/)
  assert.throws(() => normalizeSymbolConfig('test-list-widget', { fields: [null] }), /属性值不合法/)
  assert.throws(() => normalizeSymbolConfig('test-list-widget', { fields: [{ width: '3' }] }), /属性值不合法/)
  assert.throws(
    () => normalizeSymbolConfig('test-list-widget', { limited: [{ k: 'a' }, { k: 'b' }, { k: 'c' }] }),
    /项数超过上限 2/
  )
})

test('声明 objectEntry 的列表属性接受手写对象写法', () => {
  const config = normalizeSymbolConfig('test-list-widget', {
    mapping: { deviceKey: 'row.productKey', productKey: 'row.productKey', empty: '' }
  })
  assert.deepEqual(config.mapping, [
    { key: 'deviceKey', value: 'row.productKey' },
    { key: 'productKey', value: 'row.productKey' },
    { key: 'empty', value: '' }
  ])
  // 列表写法与对象写法收敛成同一份结果。
  assert.deepEqual(
    normalizeSymbolConfig('test-list-widget', { mapping: [{ key: 'a', value: 'row.a' }] }).mapping,
    normalizeSymbolConfig('test-list-widget', { mapping: { a: 'row.a' } }).mapping
  )
  // 未声明 objectEntry 的列表仍然只接受数组，不做隐式猜测。
  assert.throws(() => normalizeSymbolConfig('test-list-widget', { fields: { a: 'b' } }), /属性值不合法/)
})

test('objectEntry 声明不合法的插件配置会被拒绝', () => {
  const bad = {
    id: 'test-bad-object-entry',
    symbols: [
      {
        id: 'test-bad-object-entry-widget',
        category: 'test',
        width: 10,
        height: 10,
        parts: [{ id: 'frame', d: 'M 0 0 H 10 V 10 H 0 Z' }],
        ports: [],
        properties: [
          { key: 'm', label: '映射', kind: 'list', default: [], objectEntry: ['k'], itemSchema: [{ key: 'k', label: '键', kind: 'text', default: '' }] }
        ]
      }
    ]
  }
  registerPlugins(bad)
  try {
    assert.throws(() => normalizeSymbolConfig('test-bad-object-entry-widget', { m: { a: 'b' } }), /objectEntry 不合法/)
  } finally {
    unregisterPlugin(bad.id)
  }
})

test('resolveListLimit 收紧紧但不越过全局上限', () => {
  assert.equal(resolveListLimit({ kind: 'list' }), 50)
  assert.equal(resolveListLimit({ kind: 'list', maxItems: 3 }), 3)
  assert.equal(resolveListLimit({ kind: 'list', maxItems: 9999 }), 50)
  assert.equal(resolveListLimit({ kind: 'list', maxItems: -1 }), 50)
})

test('normalizePropertyValue 对非列表属性沿用标量校验', () => {
  assert.equal(normalizePropertyValue({ key: 'k', kind: 'text' }, 'ok'), 'ok')
  assert.equal(normalizePropertyValue({ key: 'k', kind: 'number' }, 3), 3)
  assert.throws(() => normalizePropertyValue({ key: 'k', kind: 'number' }, '3'))
})

test('标识字段接受字符串与数字并统一按字符串落盘', () => {
  // 接口返回的分类 id 常是数字，同一份配置不能因为写入方式不同而校验失败。
  const numeric = normalizeSymbolConfig('test-list-widget', { fields: [{ key: 'a', nodeId: 11 }] })
  assert.equal(numeric.fields[0].nodeId, '11')
  const text = normalizeSymbolConfig('test-list-widget', { fields: [{ key: 'a', nodeId: 'PF-01' }] })
  assert.equal(text.fields[0].nodeId, 'PF-01')
  assert.throws(() => normalizeSymbolConfig('test-list-widget', { fields: [{ key: 'a', nodeId: {} }] }), /属性值不合法/)
})
