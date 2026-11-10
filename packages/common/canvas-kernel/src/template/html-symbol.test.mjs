import assert from 'node:assert/strict'
import test from 'node:test'
import {
  HTML_SYMBOL_MAX_SCRIPT,
  evaluateHtmlSymbolScript,
  htmlSymbolScriptVariables,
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
