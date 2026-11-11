import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../catalog/catalog.mjs'
import {
  HTML_SYMBOL_MAX_SOURCE,
  renderHtmlSymbol,
  sanitizeHtmlSymbol
} from './html-symbol.mjs'
import {
  SYMBOL_PATH_MAX_LENGTH,
  SYMBOL_SOURCE_MAX_LENGTH,
  symbolLimitLabel
} from './symbol-limits.mjs'

// 这些用例锁住「64 KiB 太小」这个结论：矢量描摹的路径常有几十万字符，
// 放宽到 1 MiB 后必须真的能存下去，而不是只把报错文案改大。
const LONG = 200_000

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

test('上限是 1 MiB，并且报错文案带人类可读体量', () => {
  assert.equal(SYMBOL_SOURCE_MAX_LENGTH, 1024 * 1024)
  assert.equal(SYMBOL_PATH_MAX_LENGTH, SYMBOL_SOURCE_MAX_LENGTH)
  assert.equal(HTML_SYMBOL_MAX_SOURCE, SYMBOL_SOURCE_MAX_LENGTH)
  assert.equal(symbolLimitLabel(SYMBOL_SOURCE_MAX_LENGTH), '1048576 个字符（1 MiB）')
  assert.equal(symbolLimitLabel(65536), '65536 个字符（64 KiB）')
})

test('几十万字符的路径部件、模板、HTML 与 SVG 都能落库', () => {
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

test('超过 1 MiB 才拒绝，且报错说明是体积问题', () => {
  const over = 'M 0 0' + ' L 1 1'.repeat(SYMBOL_SOURCE_MAX_LENGTH / 6 + 1)
  assert.throws(
    () => validateSymbolDefinition({ ...base, parts: [{ id: 'outline', d: over, fill: 'none', stroke: 'outline', strokeWidth: 2 }] }),
    /路径部件的数据不能超过 1048576 个字符（1 MiB）/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, html: { source: `<b>${over}</b>`, parameters: [] } }),
    /图元 HTML 源码不能超过 1048576 个字符（1 MiB）/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, svg: { source: `<svg>${over}</svg>` } }),
    /图元 SVG 源码不能超过 1048576 个字符（1 MiB）/
  )
  assert.throws(
    () => validateSymbolDefinition({ ...base, template: { source: over, parameters: [] } }),
    /图元模板源码不能超过 1048576 个字符（1 MiB）/
  )
  assert.throws(() => sanitizeHtmlSymbol(over), /HTML 图元源码不能超过 1048576 个字符（1 MiB）/)
})
