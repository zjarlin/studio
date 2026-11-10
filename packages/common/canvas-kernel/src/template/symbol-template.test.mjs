import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluate } from './expression.mjs'
import {
  SymbolTemplateError,
  compileSymbolTemplate,
  renderSymbolParts,
  renderSymbolTemplate,
  symbolFromTemplate,
  symbolTemplateSvg,
  symbolTemplateVariables
} from './symbol-template.mjs'

const render = (source, scope) => renderSymbolTemplate(source, scope)

test('基本形状编译成 catalog 的 path parts', () => {
  const parts = render(`
    <rect x="8" y="8" width="112" height="118"/>
    <rect x="0" y="0" width="20" height="20" rx="4" fill="#123456" stroke="#fff" stroke-width="2"/>
    <circle cx="64" cy="64" r="10"/>
    <line x1="0" y1="0" x2="10" y2="20" stroke="#f00"/>
  `)
  assert.equal(parts.length, 4)
  assert.equal(parts[0].d, 'M8 8H120V126H8Z')
  assert.equal(parts[1].d, 'M4 0H16A4 4 0 0 1 20 4V16A4 4 0 0 1 16 20H4A4 4 0 0 1 0 16V4A4 4 0 0 1 4 0Z')
  assert.equal(parts[1].fill, '#123456')
  assert.equal(parts[1].strokeWidth, 2)
  assert.equal(parts[2].d, 'M54 64A10 10 0 1 0 74 64A10 10 0 1 0 54 64Z')
  assert.equal(parts[3].d, 'M0 0L10 20')
})

test('绑定、插值与三元表达式', () => {
  const parts = render(
    `<rect :width="64 + level / 2" :fill="level >= 80 ? hot : cold"/>
     <text x="64" y="120" :font-size="10 + 2">{{ label }}: {{ level }}%</text>`,
    { level: 40, label: '1# 泵', hot: '#f97316', cold: '#22c55e' }
  )
  assert.equal(parts[0].width, undefined)
  assert.match(parts[0].d, /^M0 0H84V0H0Z$/)
  assert.equal(parts[0].fill, '#22c55e')
  assert.deepEqual(
    { text: parts[1].text, fontSize: parts[1].fontSize, x: parts[1].x, y: parts[1].y },
    { text: '1# 泵: 40%', fontSize: 12, x: 64, y: 120 }
  )
})

test('<template> 外壳是透明容器，变量照常收集', () => {
  const wrapped = render(`<template>
    <rect :width="size" height="8" fill="accent"/>
    <text>{{ label }}</text>
  </template>`, { size: 40, label: '泵' })
  const bare = render(`<rect :width="size" height="8" fill="accent"/>
    <text>{{ label }}</text>`, { size: 40, label: '泵' })
  assert.deepEqual(wrapped.map(({ id, ...rest }) => rest), bare.map(({ id, ...rest }) => rest))
  assert.deepEqual(
    symbolTemplateVariables(compileSymbolTemplate('<template><text>{{ label }}</text></template>'))
      .map((entry) => entry.name),
    ['label']
  )
  assert.throws(
    () => render('<template viewBox="0 0 64 64"><rect width="8" height="8"/></template>'),
    /<template> 不支持属性 viewBox/
  )
})

test('组件侧语法给出可执行的替代路径，不静默忽略', () => {
  const event = /事件属于画布上的图元实例/
  assert.throws(() => render('<rect @click="run" width="8" height="8"/>'), event)
  assert.throws(() => render('<rect v-on:click="run" width="8" height="8"/>'), event)
  assert.throws(() => render('<rect v-model="level" width="8" height="8"/>'), /只支持 v-if/)
  assert.throws(() => render('<rect v-show="show" width="8" height="8"/>'), /只支持 v-if/)
  assert.throws(() => render('<script>alert(1)</script>'), /不执行脚本/)
  // 模板支持的四类指令仍照常工作。
  assert.equal(render('<template><rect v-if="a" width="8" height="8"/></template>', { a: 1 }).length, 1)
})

test('v-if / v-else-if / v-else 只渲染一个分支', () => {
  const source = `
    <circle v-if="state === 'alarm'" cx="10" cy="10" r="1" fill="#f00"/>
    <circle v-else-if="state === 'running'" cx="20" cy="20" r="2" fill="#0f0"/>
    <circle v-else cx="30" cy="30" r="3" fill="#888"/>`
  assert.equal(render(source, { state: 'alarm' })[0].fill, '#f00')
  assert.equal(render(source, { state: 'running' })[0].fill, '#0f0')
  assert.equal(render(source, { state: 'idle' })[0].fill, '#888')
})

test('v-for 展开并与 index 组合，id 不重复', () => {
  const parts = render(
    `<g v-for="(point, index) in points">
       <rect :x="index * 10" width="4" height="4"/>
       <text :y="index">{{ point.name }}</text>
     </g>`,
    { points: [{ name: 'a' }, { name: 'b' }] }
  )
  assert.equal(parts.length, 4)
  assert.equal(new Set(parts.map((part) => part.id)).size, 4)
  assert.equal(parts[0].d, 'M0 0H4V4H0Z')
  assert.equal(parts[2].d, 'M10 0H14V4H10Z')
  assert.equal(parts[1].text, 'a')
  assert.equal(parts[3].text, 'b')
})

test('表达式是白名单求值，只允许内置函数、不穿透原型', () => {
  assert.throws(() => render('<rect :x="foo(1)"/>'), /不支持函数/)
  assert.throws(() => render('<rect :x="a.constructor"/>', { a: {} }), /禁止访问 constructor/)
  assert.throws(() => render('<rect :x="a[\'__proto__\']"/>', { a: {} }), /禁止访问 __proto__/)
  assert.throws(() => render('<rect :x="nope"/>'), /未定义的变量：nope/)
  // 自定义取值逻辑：内置函数可用，但只能是固定表里的纯函数。
  assert.equal(evaluate('Round(1.26, 1)', {}), 1.3)
  assert.equal(evaluate('Fixed(2, 1)', {}), '2.0')
  assert.equal(evaluate('FormatTime(0, "YYYY")', {}), '1970')
})

test('未知标签、未知属性与文本位置都带行列', () => {
  const unknownTag = catchError(() => render('<div/>'))
  assert.ok(unknownTag instanceof SymbolTemplateError)
  assert.equal(unknownTag.line, 1)
  assert.equal(unknownTag.column, 1)
  assert.match(unknownTag.message, /图元不支持 <div>/)

  const unknownAttr = catchError(() => render('<rect x="0" y="0" color="red"/>'))
  assert.match(unknownAttr.message, /<rect> 不支持属性 color/)

  const looseText = catchError(() => render('<g>hello</g>'))
  assert.match(looseText.message, /文本必须写在 <text> 里/)

  const broken = catchError(() => render('<g>\n  <rect x="0" width="1"\n</g>'))
  assert.equal(broken.line, 3)
})

test('标签必须按顺序闭合，自闭合与省略闭合都支持', () => {
  assert.equal(render('<g><rect width="1" height="1"></g>').length, 1)
  assert.throws(() => render('<g><rect width="1" height="1"></g></g>'), /多余的 <\/g>/)
  assert.throws(() => render('<g><rect width="1" height="1">'), /没有闭合/)
})

test('同一份源码只解析一次', () => {
  const source = '<rect width="1" height="1"/>'
  assert.equal(compileSymbolTemplate(source), compileSymbolTemplate(source))
})

test('parts 导出 SVG 时转义文本', () => {
  const parts = render('<text x="64" y="64">{{ label }}</text>', { label: '<a & "b">' })
  const svg = symbolTemplateSvg(parts)
  assert.match(svg, /&lt;a &amp; &quot;b&quot;&gt;/)
  assert.match(svg, /viewBox="0 0 128 128"/)
})

function catchError(fn) {
  try {
    fn()
  } catch (error) {
    return error
  }
  throw new Error('expected to throw')
}

test('一段模板定义成图元，parts 与默认变量一致', () => {
  const symbol = symbolFromTemplate({
    code: 'pump-tpl',
    name: '泵',
    category: 'custom',
    template: '<rect width="128" height="128" :fill="on ? hot : cold"/><circle cx="64" cy="64" r="20"/>',
    defaults: { on: true, hot: '#f00', cold: '#333' }
  })
  assert.equal(symbol.code, 'pump-tpl')
  assert.equal(symbol.width, 128)
  assert.equal(symbol.parts.length, 2)
  assert.equal(symbol.parts[0].fill, '#f00')
  assert.deepEqual(symbol.ports, [])
  assert.throws(() => symbolFromTemplate({ template: '' }), /缺少 code/)
})

test('自动提取自由变量，v-for 局部名不计入', () => {
  const source = `
    <rect :width="level * 2" :fill="state === 'alarm' ? hot : cold"/>
    <g v-for="(point, index) in points">
      <text :x="index * 4">{{ point.name }} {{ label }}</text>
    </g>`
  assert.deepEqual(
    symbolTemplateVariables(compileSymbolTemplate(source)).map((entry) => entry.name),
    ['level', 'state', 'hot', 'cold', 'points', 'label']
  )
})

test('v-for 展开出的部件 id 仍是合法标识符', () => {
  const parts = render('<g v-for="i in 3"><rect width="1" height="1"/></g>')
  assert.equal(parts.length, 3)
  assert.deepEqual(parts.map((part) => part.id), ['t0_p18', 't1_p18', 't2_p18'])
  assert.ok(parts.every((part) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part.id)))
})
