import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import { resolveSymbolHtml, templateProperties } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import {
  HTML_STARTER_TEMPLATE,
  htmlParameters,
  htmlPreview,
  htmlStateFromContent,
  symbolContentFromHtml
} from './symbol-html-model.mjs'

test('变量自动成为参数，旧值保留；运行变量不进参数表', () => {
  const first = htmlParameters(HTML_STARTER_TEMPLATE)
  assert.deepEqual(first.map((item) => item.name), ['level'])
  const edited = [{ name: 'level', type: 'number', value: 72 }]
  assert.deepEqual(htmlParameters(HTML_STARTER_TEMPLATE, edited), edited)
  // value/state/label/quality/fillFraction 由运行期注入，粘贴调用它们的 HTML 不会生成参数。
  assert.deepEqual(htmlParameters('<b>{{ value > 80 ? "高温" : "正常" }} {{ state }}</b>'), [])
})

test('预览按参数渲染并清洗', () => {
  const html = htmlPreview('<b onclick="x()">{{ name }}</b>', [{ name: 'name', type: 'string', value: '泵' }])
  assert.equal(html.includes('onclick'), false)
  assert.ok(html.includes('<b>泵</b>'))
})

test('自定义取值逻辑直接使用运行变量与内置函数', () => {
  const html = htmlPreview(
    '<b>{{ value > 80 ? "高温" : "正常" }} {{ Round(value, 1) }} {{ state }}</b>',
    [],
    { value: 85.26, state: 'alarm' }
  )
  assert.ok(html.includes('高温'))
  assert.ok(html.includes('85.3'))
  assert.ok(html.includes('alarm'))
})

test('保存的 content 能通过共享严格校验，且带 html 与静态兜底 parts', () => {
  const content = symbolContentFromHtml({
    category: '项目图库',
    source: HTML_STARTER_TEMPLATE,
    parameters: [
      { name: 'label', type: 'string', value: '1# 泵' },
      { name: 'level', type: 'number', value: 60 }
    ],
    ports: [{ id: 'out', x: 128, y: 64 }]
  })
  const validated = validateSymbolDefinition({ code: 'custom_card', name: '卡片', ...content })
  assert.equal(validated.html.parameters.length, 1)
  assert.equal(validated.parts.length, 1)
  assert.equal(validated.template, undefined)
})

test('模板与 HTML 不能同时存在', () => {
  const content = symbolContentFromHtml({
    category: 'c',
    source: HTML_STARTER_TEMPLATE,
    parameters: htmlParameters(HTML_STARTER_TEMPLATE)
  })
  assert.throws(
    () => validateSymbolDefinition({ code: 'custom_x', category: 'c', ...content, template: { source: '<rect/>', parameters: [] } }),
    /二选一/
  )
})

test('运行期解析把节点覆盖与读数注入 HTML', () => {
  const htmlSymbol = {
    parts: [],
    html: { source: '<b>{{ level }}</b>', parameters: [{ name: 'level', type: 'number', value: 1 }] }
  }
  assert.deepEqual(resolveSymbolHtml(htmlSymbol, { level: 33 }), { html: '<b>33</b>', failed: false })
  assert.deepEqual(resolveSymbolHtml(htmlSymbol, {}, { value: 9 }), { html: '<b>1</b>', failed: false })
  assert.equal(resolveSymbolHtml({ parts: [] }, {}).html, '')
  // 未绑定 / 设计态也有缺省运行值，粘贴 {{ value }} 不会整块失败。
  assert.deepEqual(
    resolveSymbolHtml({ parts: [], html: { source: '<b>{{ value }}</b>', parameters: [] } }, {}),
    { html: '<b></b>', failed: false }
  )
  assert.equal(resolveSymbolHtml({ parts: [], html: { source: '<b>{{ nope.deep() }}</b>', parameters: [] } }, {}).failed, true)
})

test('HTML 参数进入属性面板 schema', () => {
  const properties = templateProperties({
    parts: [],
    html: { source: 'x', parameters: [{ name: 'label', type: 'string', value: '泵' }] }
  })
  assert.deepEqual(properties.map((item) => [item.key, item.kind]), [['label', 'text']])
})

test('空白 HTML 图元源码不伪造状态', () => {
  assert.deepEqual(htmlStateFromContent({}), { source: '', parameters: [] })
  assert.deepEqual(
    htmlStateFromContent({ html: { source: '<b>1</b>', parameters: [{ name: 'a', type: 'number', value: 1 }] } }),
    { source: '<b>1</b>', parameters: [{ name: 'a', type: 'number', value: 1 }] }
  )
  assert.throws(() => symbolContentFromHtml({ category: 'c', source: '   ', parameters: [] }), /没有可见内容/)
})
