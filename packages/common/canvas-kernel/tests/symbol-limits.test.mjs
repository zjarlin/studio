import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../frontend/catalog/catalog.mjs'
import {
  renderHtmlSymbol,
  sanitizeHtmlSymbol
} from '../frontend/template/html-symbol.mjs'
const LONG = 1_200_000

const base = {
  code: 'custom_long',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }],
  ports: [],
  signals: []
}

function pathData(length) {
  const head = 'M 0 0'
  return head + ' L 1 1'.repeat(Math.ceil((length - head.length) / 6)).slice(0, length - head.length)
}

test('超过原 1 MiB 上限的路径部件、模板、HTML 与 SVG 均完整保留', () => {
  const d = pathData(LONG)
  assert.equal(d.length, LONG)
  const validated = validateSymbolDefinition({
    ...base,
    parts: [{ id: 'outline', d, fill: 'none', stroke: 'outline', strokeWidth: 2 }]
  })
  assert.equal(validated.parts[0].d.length, LONG)

  const html = `<b>${'x'.repeat(LONG)}</b>`
  assert.equal(validateSymbolDefinition({ ...base, html: { source: html, parameters: [] } }).html.source.length, html.length)
  assert.equal(sanitizeHtmlSymbol(html).length > 0, true)
  assert.equal(renderHtmlSymbol(html), html)

  const svg = `<svg viewBox="0 0 128 128"><path d="${d}"/></svg>`
  assert.equal(validateSymbolDefinition({ ...base, svg: { source: svg } }).svg.source.length, svg.length)

  const template = `<path d="${d}" fill="body" stroke="outline" strokeWidth="2"/>`
  assert.equal(
    validateSymbolDefinition({ ...base, template: { source: template, parameters: [] } }).template.source.length,
    template.length
  )
})

test('大型 HTML 不受模板的 1 MiB 源码上限约束', () => {
  const source = `<svg viewBox="0 0 128 128"><path d="${pathData(2_400_000)}"/></svg>`
  assert.equal(validateSymbolDefinition({ ...base, html: { source, parameters: [] } }).html.source, source)
  assert.equal(renderHtmlSymbol(source), source)
  assert.ok(sanitizeHtmlSymbol(source).includes('viewBox="0 0 128 128"'))
})
