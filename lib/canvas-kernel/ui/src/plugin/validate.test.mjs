import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCanvasPlugin, validateSymbolPlugin } from './validate.mjs'

const symbol = (extra = {}) => ({
  id: 'pump',
  name: '泵',
  category: 'machines',
  width: 128,
  height: 128,
  parts: [{ id: 'body', d: 'M 0 0 L 10 10 Z', fill: 'body' }],
  ports: [{ id: 'in', x: 8, y: 64 }],
  ...extra,
})

test('合法图元与插件通过校验', () => {
  assert.deepEqual(validateSymbolPlugin(symbol()), [])
  assert.deepEqual(validateCanvasPlugin({ id: 'industrial', symbols: [symbol()] }), [])
})

test('缺少必填字段报错', () => {
  assert.ok(validateSymbolPlugin(symbol({ id: '' })).some((e) => e.includes('id')))
  assert.ok(validateSymbolPlugin(symbol({ category: '' })).some((e) => e.includes('category')))
  assert.ok(validateSymbolPlugin(symbol({ width: 0 })).some((e) => e.includes('宽高')))
  assert.ok(validateSymbolPlugin(symbol({ parts: [] })).some((e) => e.includes('零件')))
})

test('零件标识重复与空零件报错', () => {
  const duplicated = symbol({ parts: [{ id: 'a', d: 'M0 0' }, { id: 'a', d: 'M1 1' }] })
  assert.ok(validateSymbolPlugin(duplicated).some((e) => e.includes('重复')))
  const empty = symbol({ parts: [{ id: 'a', fill: 'body' }] })
  assert.ok(validateSymbolPlugin(empty).some((e) => e.includes('没有图片、路径或文本')))
})

test('端口越界与坐标非数报错', () => {
  assert.ok(validateSymbolPlugin(symbol({ ports: [{ id: 'in', x: 999, y: 0 }] })).some((e) => e.includes('超出画布')))
  assert.ok(validateSymbolPlugin(symbol({ ports: [{ id: 'in', x: 'x', y: 0 }] })).some((e) => e.includes('有限数')))
})

test('属性贡献：key 重复与非法 kind 报错', () => {
  const bad = symbol({ properties: [
    { key: 'speed', label: '转速', kind: 'number' },
    { key: 'speed', label: '转速2', kind: 'number' },
  ] })
  assert.ok(validateSymbolPlugin(bad).some((e) => e.includes('key 重复')))
  const wrongKind = symbol({ properties: [{ key: 'x', label: 'x', kind: 'video' }] })
  assert.ok(validateSymbolPlugin(wrongKind).some((e) => e.includes('不在允许范围')))
})

test('事件贡献：未知类型与非函数 onEvent 报错', () => {
  const bad = symbol({ events: [{ id: 'e1', kind: 'ON_DRAG', label: '拖拽' }] })
  assert.ok(validateSymbolPlugin(bad).some((e) => e.includes('不在允许范围')))
  const notFn = symbol({ events: [{ id: 'e1', kind: 'CLICK', label: '点击', onEvent: 1 }] })
  assert.ok(validateSymbolPlugin(notFn).some((e) => e.includes('onEvent 必须是函数')))
})

test('插件图元标识重复与生命周期非函数报错', () => {
  const dup = validateCanvasPlugin({ id: 'p', symbols: [symbol(), symbol()] })
  assert.ok(dup.some((e) => e.includes('图元标识重复')))
  const badSetup = validateCanvasPlugin({ id: 'p', symbols: [symbol()], setup: 1 })
  assert.ok(badSetup.some((e) => e.includes('setup 必须是函数')))
})
