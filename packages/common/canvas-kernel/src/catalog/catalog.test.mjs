import assert from 'node:assert/strict'
import test from 'node:test'
import { INDUSTRIAL_SYMBOLS, validateSymbolDefinition } from './catalog.mjs'

const base = {
  code: 'custom_component',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }],
  ports: [],
  signals: []
}

test('组件图元只保存组件键，不保存源码', () => {
  const validated = validateSymbolDefinition({ ...base, component: { key: 'process-value-display' } })
  assert.deepEqual(validated.component, { key: 'process-value-display' })
  assert.equal(validated.html, undefined)
  assert.equal(validated.template, undefined)
})

test('组件键必须是字母开头的标识符', () => {
  for (const key of ['', '1abc', 'has space', 'a'.repeat(65), '-lead']) {
    assert.throws(() => validateSymbolDefinition({ ...base, component: { key } }), /组件键无效/)
  }
  assert.throws(() => validateSymbolDefinition({ ...base, component: { key: 'ok', src: 'x' } }), /未支持字段/)
  assert.throws(() => validateSymbolDefinition({ ...base, component: 'process-value-display' }), /组件声明无效/)
})

test('组件图元与模板 / HTML / SVG / 图表互斥', () => {
  const component = { key: 'process-value-display' }
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, html: { source: '<b>x</b>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, template: { source: '<rect/>', parameters: [] } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, svg: { source: '<svg/>' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, component, chart: { kind: 'LINE' } }),
    /不能再写模板、HTML、SVG 或图表/
  )
})

test('内置工业图元都不带组件键', () => {
  for (const symbol of INDUSTRIAL_SYMBOLS) {
    assert.equal(symbol.component, undefined, symbol.code)
  }
})
