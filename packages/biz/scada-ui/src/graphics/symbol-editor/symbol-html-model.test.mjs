import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import { resolveSymbolHtml } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import {
  htmlParameters,
  htmlPreview,
  symbolContentFromHtml
} from './symbol-html-model.mjs'

test('运行变量与脚本派生变量都不生成参数', () => {
  assert.deepEqual(
    htmlParameters('<b>{{ value }} {{ temp }} {{ title }}</b>', [], 'temp = value + 1'),
    [{ name: 'title', type: 'string', value: '' }]
  )
})

test('预览先跑取值脚本再渲染 HTML', () => {
  const html = htmlPreview(
    '<b>{{ value > 80 ? "高温" : "正常" }} {{ statusText }}</b>',
    [],
    { value: 85.26 },
    'statusText = value > 120 ? "超高温" : "偏高"'
  )
  assert.ok(html.includes('高温'))
  assert.ok(html.includes('偏高'))
})

test('保存的 HTML 图元带 script，并能被运行期与共享校验接受', () => {
  const content = symbolContentFromHtml({
    category: '项目图库',
    source: '<b>{{ temp }} {{ statusText }}</b>',
    parameters: [],
    script: 'temp = value\nstatusText = temp > 80 ? "高温" : "正常"'
  })
  const validated = validateSymbolDefinition({ code: 'custom_script', name: '脚本图元', ...content })
  assert.equal(validated.html.script, 'temp = value\nstatusText = temp > 80 ? "高温" : "正常"')
  assert.deepEqual(resolveSymbolHtml(validated, {}, { value: 90 }), {
    html: '<b>90 高温</b>',
    failed: false
  })
})

test('注入引擎后图元取值脚本与项目脚本同一套语法（可 for 遍历）', async () => {
  const { setHtmlScriptEngine } = await import(
    '../../../../../common/canvas-kernel/src/template/html-symbol.mjs'
  )
  const { htmlScriptEngine } = await import('../../runtime/html-script-engine.mjs')
  setHtmlScriptEngine(htmlScriptEngine)
  try {
    const html = htmlPreview(
      '<b>{{ total }} / {{ names }}</b>',
      [],
      { rows: [{ v: 1 }, { v: 2 }], tags: ['A', 'B'] },
      'total = 0\nfor i = 0 to Count(rows) - 1\ntotal = total + rows[i].v\nnext\nnames = Join(tags, "、")'
    )
    assert.ok(html.includes('3'))
    assert.ok(html.includes('A、B'))
  } finally {
    setHtmlScriptEngine(null)
  }
})
