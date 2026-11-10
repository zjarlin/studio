import assert from 'node:assert/strict'
import test from 'node:test'
import {
  HTML_SYMBOL_MAX_SCRIPT,
  evaluateHtmlSymbolScript,
  htmlSymbolFragment,
  htmlSymbolScriptVariables,
  htmlSymbolSvgDocument,
  renderHtmlSymbol,
  sanitizeHtmlSymbol
} from './html-symbol.mjs'

test('取值脚本按行执行并可引用前面的结果', () => {
  const values = evaluateHtmlSymbolScript(
    'temp = value\nstatusText = temp > 80 ? "高温" : "正常"\ncolor = Round(temp, 1);',
    { value: 85.26 }
  )
  assert.deepEqual(values, { temp: 85.26, statusText: '高温', color: 85.3 })
  assert.deepEqual(
    evaluateHtmlSymbolScript('temp = value // 当前读数\nurl = "http://a//b"', { value: 1 }),
    { temp: 1, url: 'http://a//b' }
  )
  assert.deepEqual(htmlSymbolScriptVariables('a = 1\nB = a + 1\nA = 2'), ['a', 'B', 'A'])
})

test('取值脚本只接受 name = 表达式，不做任意 JS', () => {
  assert.throws(() => evaluateHtmlSymbolScript('alert(1)', {}), /每行只支持/)
  assert.throws(() => evaluateHtmlSymbolScript('a = nope', {}), /未定义的变量：nope/)
  assert.throws(() => evaluateHtmlSymbolScript('a = '.repeat(0) + 'x'.repeat(HTML_SYMBOL_MAX_SCRIPT + 1), {}), /不能超过/)
})

test('HTML 插值转义设备读数，脚本结果同样按文本输出', () => {
  const text = renderHtmlSymbol('<b>{{ value }}</b>', { value: '<img onerror=1>' })
  assert.ok(text.includes('&lt;img'))
  const cleaned = sanitizeHtmlSymbol('<b onclick="x()">{{ value }}</b>')
  assert.equal(cleaned.includes('onclick'), false)
})

test('整段 HTML 文档收敛成图元片段，不留外壳与 title 文本', () => {
  const document = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>页面标题</title>
<style>html, body { margin: 0; height: 100vh } .box { width: 100% }</style></head>
<body><main class="box"><p>图元内容</p></main></body></html>`
  const fragment = htmlSymbolFragment(document)
  assert.equal(/<\/?(?:html|head|body|meta|title)\b/i.test(fragment), false)
  assert.ok(fragment.includes('<main class="box"><p>图元内容</p></main>'))
  // head 里的样式保留，并把 html/body 选择器与 vh 单位改写到图元盒子。
  assert.ok(fragment.includes('.scada-html-symbol'))
  assert.ok(fragment.includes('height: 100%'))

  const cleaned = sanitizeHtmlSymbol(document)
  assert.equal(cleaned.includes('页面标题'), false)
  assert.ok(cleaned.includes('图元内容'))
})

test('快照是合法 XML：补 svg 命名空间、空元素自闭合且不重复转义实体', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div><svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>' +
      '<p>a &amp; b & c</p><br><img src="data:image/png;base64,iVBORw0KGgo="></div>'
  )
  const document = htmlSymbolSvgDocument({ html: cleaned, width: 128, height: 128 })
  assert.ok(document.includes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'))
  assert.ok(document.includes('<br />'))
  assert.ok(document.includes('<img src="data:image/png;base64,iVBORw0KGgo=" />'))
  assert.ok(document.includes('a &amp; b &amp; c'))
  assert.equal(document.includes('&amp;amp;'), false)
})

test('Vue 风格指令编译成 HTML 字符串：v-if / v-for / :attr / v-show', async () => {
  const { renderHtmlSymbol } = await import('./html-symbol.mjs')
  const html = renderHtmlSymbol(
    `<div :class="state"><b v-if="n > 1">多</b><b v-else>少</b>` +
      `<i v-for="row in rows">{{ row }}</i><u v-show="0">隐</u></div>`,
    { state: 'run', n: 2, rows: ['a', 'b'] }
  )
  assert.equal(html, '<div class="run"><b>多</b><i>a</i><i>b</i><u style="display:none">隐</u></div>')
})

test('指令模板转义读数，列表项变量不进参数表', async () => {
  const { htmlSymbolVariables, renderHtmlSymbol } = await import('./html-symbol.mjs')
  assert.equal(renderHtmlSymbol('<i v-for="r in rows">{{ r }}</i>', { rows: ['<x>'] }), '<i>&lt;x&gt;</i>')
  assert.deepEqual(
    htmlSymbolVariables('<i v-for="r in rows">{{ r }}</i>{{ extra }}').map((item) => item.name),
    ['rows', 'extra']
  )
})

test('事件绑定与组件指令在模板里被明确拒绝，而不是静默忽略', async () => {
  const { renderHtmlSymbol } = await import('./html-symbol.mjs')
  assert.throws(() => renderHtmlSymbol('<b @click="x">a</b>', { x: 1 }), /不支持事件绑定/)
  // v-model 之类是组件语义；静默丢掉会让人以为写了就生效。
  assert.throws(() => renderHtmlSymbol('<input v-model="x">', { x: 1 }), /不支持 v-model/)
})

test('模板指令可与内联 SVG 混用，并保留大小写敏感属性', async () => {
  const { renderHtmlSymbol } = await import('./html-symbol.mjs')
  const html = renderHtmlSymbol(
    '<svg viewBox="0 0 10 10"><rect v-for="i in 2" :key="i" :width="i * 2" height="2" /></svg>',
    {}
  )
  assert.equal(html, '<svg viewBox="0 0 10 10"><rect width="2" height="2"></rect><rect width="4" height="2"></rect></svg>')
})
