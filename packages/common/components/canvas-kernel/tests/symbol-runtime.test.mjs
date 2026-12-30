import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSymbolHtml, resolveSymbolParts, templateScope, templateContextRefs, templateProperties } from '../frontend/template/symbol-runtime.mjs'

const symbol = {
  code: 'custom_demo',
  category: '项目图库',
  width: 128,
  height: 128,
  parts: [{ id: 'frame', d: 'M0 0H128V128H0Z', fill: 'none', stroke: 'outline', strokeWidth: 0 }],
  ports: [],
  signals: [],
  html: { source: '<b>{{ total }} {{ title }}</b>', parameters: [{ name: 'title', type: 'string', value: '合计' }] }
}

test('接口取值脚本产出的变量进入图元作用域，节点配置不被覆盖', () => {
  const resolved = resolveSymbolHtml(symbol, { title: '小计' }, { value: 1, variables: { total: 3, title: '不应覆盖' } })
  assert.equal(resolved.failed, false)
  assert.equal(resolved.html, '<b>3 小计</b>')
})

test('没有派生变量时不伪造变量；缺变量按失败回退，不输出半成品', () => {
  // `total` 只有接口取值脚本才会产出：没有它时整段回退，而不是留下 `{{ total }}` 或空白片段。
  assert.deepEqual(resolveSymbolHtml(symbol, {}, { value: 1 }), { html: '', failed: true })
  assert.equal(resolveSymbolParts(symbol, {}, {}).failed, false)
})

test('模板作用域：参数默认值 → 节点配置，未定义不写入', () => {
  assert.deepEqual(templateScope(symbol, { title: undefined, x: 1 }), { title: '合计', x: 1 })
})

test('实时路径必须拿到脚本：keepScripts 保留，默认仍然清掉', () => {
  // 这是实际踩到的坑：运行态复用静态路径的 resolveSymbolHtml，脚本被清洗掉，
  // 结果 iframe 里是一个「有 canvas 但没有一句 JS」的空壳，动画永远不动。
  const live = {
    code: 'live_demo',
    width: 64,
    height: 64,
    html: { source: '<canvas id="c"></canvas><script>draw()</script>' }
  }
  const plain = resolveSymbolHtml(live, {}, {})
  assert.equal(/<script/i.test(plain.html), false, '静态快照路径必须清掉脚本')

  const kept = resolveSymbolHtml(live, {}, {}, { keepScripts: true })
  assert.equal(kept.failed, false)
  assert.ok(kept.html.includes('draw()'), '实时路径必须保留脚本')
  assert.equal(kept.scripts, 1)
  assert.equal(kept.externalScripts, 0)
})

test('模板 ctx 引用：模板里 ctx.温度 走运行态上下文，不进入可编辑参数', () => {
  const ctxSymbol = {
    code: 'ctx_demo',
    category: '项目图库',
    width: 64,
    height: 64,
    parts: [{ id: 'frame', d: 'M0 0H64V64H0Z', fill: 'none', stroke: 'outline', strokeWidth: 0 }],
    template: {
      source: '<rect x="0" y="0" :width="ctx.宽度" height="16" fill="accent"/><text x="0" y="32">{{ ctx.温度 }}</text>',
      parameters: []
    }
  }
  // 没有运行态数据时 ctx 仍是空对象：表达式可求值，但不产出「缺变量」错误。
  const design = resolveSymbolParts(ctxSymbol, {}, {})
  assert.equal(design.failed, false)
  assert.equal(templateContextRefs(ctxSymbol).sort().join(','), '宽度,温度')
  // 运行态把 ctx 快照灌进去，宽高与文字随读数改变。
  const live = resolveSymbolParts(ctxSymbol, {}, { runtimeContext: { 宽度: 40, 温度: 68.5 } })
  assert.equal(live.failed, false)
  assert.ok(JSON.stringify(live.parts).includes('68.5'))
  // 参数表不把 ctx 的成员当成设计态参数。
  const parameters = templateProperties(ctxSymbol).map((item) => item.key)
  assert.equal(parameters.includes('ctx'), false)
  assert.equal(parameters.length, 0)
})

test('keepScripts 下外链脚本既计数也保留在正文里', () => {
  // 实时路径不清洗：外链脚本是作者代码的一部分，拦住它只会让「预览好好的、
  // 运行时少一个依赖」。计数仍然有用 —— 宿主据此判断要不要注入运行时脚本。
  const symbolWithExternal = {
    code: 'ext_demo',
    width: 64,
    height: 64,
    html: { source: '<div>a</div><script src="https://x/a.js"></script><script>x()</script>' }
  }
  const kept = resolveSymbolHtml(symbolWithExternal, {}, {}, { keepScripts: true })
  assert.equal(kept.externalScripts, 1)
  assert.equal(kept.scripts, 1)
  assert.ok(kept.html.includes('src="https://x/a.js"'))
  assert.ok(kept.html.includes('x()'))
})
