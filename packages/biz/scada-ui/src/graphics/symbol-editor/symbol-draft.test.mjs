import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import {
  draftFromSymbol,
  emptySymbolDraft,
  symbolContentFromDraft
} from './symbol-draft.mjs'

test('空白草稿不带任何配方，保存后只有静态部件', () => {
  const draft = emptySymbolDraft('custom_1', '图元')
  const content = symbolContentFromDraft(draft)
  assert.deepEqual(Object.keys(content).sort(), ['category', 'height', 'parts', 'ports', 'signals', 'width'])
  const validated = validateSymbolDefinition({ code: 'custom_1', name: '图元', ...content })
  assert.equal(validated.component, undefined)
  assert.equal(validated.html, undefined)
})

test('组件草稿落库成组件键，并优先于其它配方', () => {
  const draft = {
    ...emptySymbolDraft('custom_2', '组件图元'),
    component: ' process-value-display ',
    html: '<b>x</b>',
    template: '<rect/>',
    chart: { kind: 'LINE' }
  }
  const content = symbolContentFromDraft(draft)
  assert.deepEqual(content.component, { key: 'process-value-display' })
  assert.equal(content.html, undefined)
  assert.equal(content.template, undefined)
  assert.equal(content.chart, undefined)
  const validated = validateSymbolDefinition({ code: 'custom_2', name: '组件图元', ...content })
  assert.deepEqual(validated.component, { key: 'process-value-display' })
})

test('从组件图元资产还原草稿，未知字段不复制', () => {
  const draft = draftFromSymbol({
    kind: 'SYMBOL',
    code: 'custom_3',
    name: '组件图元',
    content: {
      category: '项目图库',
      width: 160,
      height: 72,
      parts: [{ id: 'frame', d: 'M0 0H1V1H0Z', fill: 'none', stroke: 'outline', strokeWidth: 0 }],
      ports: [],
      signals: [],
      component: { key: 'process-value-display' },
      runtime: { secret: 1 }
    }
  })
  assert.equal(draft.component, 'process-value-display')
  assert.equal(draft.html, '')
  assert.equal(draft.runtime, undefined)
})
