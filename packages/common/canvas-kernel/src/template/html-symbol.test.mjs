import assert from 'node:assert/strict'
import test from 'node:test'
import {
  HTML_SYMBOL_MAX_SOURCE,
  HtmlSymbolError,
  htmlSymbolVariables,
  renderHtmlSymbol,
  sanitizeHtmlSymbol
} from './html-symbol.mjs'

test('插值用同一份表达式求值器，值被转义', () => {
  const html = renderHtmlSymbol('<div class="v">{{ level > 10 ? level : 0 }}</div>', { level: 42 })
  assert.equal(html, '<div class="v">42</div>')
  assert.equal(renderHtmlSymbol('<b>{{ label }}</b>', { label: '<img src=x onerror=1>' }), '<b>&lt;img src=x onerror=1&gt;</b>')
})

test('表达式错误带行列，编辑器可以直达', () => {
  assert.throws(
    () => renderHtmlSymbol('<div>\n  {{ level. }}</div>', { level: 1 }),
    (error) => {
      assert.ok(error instanceof HtmlSymbolError)
      assert.equal(error.line, 2)
      return true
    }
  )
})

test('自由变量按首次出现排序，重复只出现一次', () => {
  const names = htmlSymbolVariables('<div>{{ label }}</div><span>{{ level }} {{ label }}</span>').map((entry) => entry.name)
  assert.deepEqual(names, ['label', 'level'])
})

test('清洗丢弃可执行元素与事件属性，保留展示结构', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div onclick="alert(1)"><script>alert(1)</script><span style="color:red">值</span>' +
      '<img src="https://evil/x.png"><img src="data:image/png;base64,AAA"></div>'
  )
  assert.ok(!cleaned.includes('onclick'))
  assert.ok(!cleaned.includes('script'))
  assert.ok(!cleaned.includes('https://evil'))
  assert.ok(cleaned.includes('data:image/png;base64,AAA'))
  assert.ok(cleaned.includes('<span style="color:red">'))
})

test('外链样式与远程 url() 直接拒绝', () => {
  assert.throws(() => sanitizeHtmlSymbol('<style>@import "https://a/b.css";</style>'), /外部样式/)
  assert.throws(() => sanitizeHtmlSymbol('<div style="background:url(https://a/b.png)"></div>'), /外部样式/)
  assert.equal(sanitizeHtmlSymbol('<div style="background:url(data:image/png;base64,AA)"></div>').includes('url(data:'), true)
})

test('超长源码被拒绝，内联 svg 可正常通过', () => {
  assert.throws(() => renderHtmlSymbol('a'.repeat(HTML_SYMBOL_MAX_SOURCE + 1)), /不能超过/)
  const svg = sanitizeHtmlSymbol('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
  assert.ok(svg.includes('<svg'))
  assert.ok(svg.includes('viewBox'))
  assert.ok(svg.includes('<rect'))
})

test('snapshot SVG 包一层 foreignObject，颜色通过 CSS 变量注入', async () => {
  const { htmlSymbolSvgDocument, htmlSymbolDataUrl } = await import('./html-symbol.mjs')
  const svg = htmlSymbolSvgDocument({
    html: '<div style="color:var(--sym-accent)">42</div>',
    width: 128,
    height: 128,
    palette: { accent: '#34d399' }
  })
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"'))
  assert.ok(svg.includes('<foreignObject x="0" y="0" width="128" height="128">'))
  assert.ok(svg.includes('class="scada-html-symbol"'))
  assert.ok(svg.includes('body,.scada-html-symbol{--sym-accent:#34d399;}'))
  assert.ok(svg.includes('xmlns="http://www.w3.org/1999/xhtml"'))
  assert.ok(htmlSymbolDataUrl({ html: '<b>1</b>' }).startsWith('data:image/svg+xml;charset=utf-8,'))
})
