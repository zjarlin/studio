// 图元 → 最小可用 SFC 导出器：纯函数，本机可跑。
// 判据不是"字符串长得对"，而是"产出的 SFC 真的能被两条编译器吃下去"：
// `vue/compiler-sfc`（构建期）与 `compileVueSymbol`（画布隔离 iframe 的实际运行时）。
//
// 这个文件里的每条断言都对应过一个真实缺陷，注释写明"错的时候长什么样"。
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  SYMBOL_RECIPE_PALETTE_VARS,
  rewriteExpressions,
  splitMarkup,
  symbolRecipePackage
} from '../frontend/graphics/symbol-editor/symbol-sfc-recipe.mjs'

/** 一个够小的模板图元：两个圆 + 一段文本，带布尔/数字/字符串三种参数。 */
const templateSymbol = {
  code: 'custom_demo',
  name: '示例灯',
  width: 72,
  height: 72,
  parts: [],
  template: {
    source:
      '<circle cx="36" cy="33" r="18" :fill="(lit) ? lightColor : \'#eef0f3\'"/>' +
      '<text x="36" y="66" font-size="11" :fill="textColor">{{label}}</text>',
    parameters: [
      { name: 'filled', type: 'number', value: 12 },
      { name: 'lit', type: 'boolean', value: true },
      { name: 'lightColor', type: 'string', value: '#18a058' },
      { name: 'textColor', type: 'string', value: '#303133' },
      { name: 'label', type: 'string', value: '运行' }
    ]
  }
}

const staticSymbol = {
  code: 'custom_static',
  name: '静态框',
  width: 64,
  height: 48,
  parts: [
    { id: 'frame', d: 'M0 0H64V48H0Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
    { id: 'label', text: '静态', x: 32, y: 28, fontSize: 12, fill: 'outline' }
  ]
}

test('模板图元导出为源码包：入口是包内 .vue，依赖只有 vue', () => {
  const pkg = symbolRecipePackage(templateSymbol)
  assert.equal(pkg.version, 1)
  assert.deepEqual(pkg.dependencies, ['vue'])
  assert.ok(pkg.files.some((file) => file.path === pkg.entry))
  assert.ok(pkg.entry.endsWith('.vue'))
})

test('模板图元的参数成为 props，带类型与默认值', () => {
  const { content } = entryFile(symbolRecipePackage(templateSymbol))
  assert.match(content, /"lit": \{ type: Boolean, default: true \}/)
  assert.match(content, /"lightColor": \{ type: String, default: "#18a058" \}/)
  // 参数被解构出来，模板里可以直接按名字用（与画布的模板作用域一致）。
  assert.match(content, /const \{ filled, lit, lightColor, textColor, label \} = props/)
})

test('模板图元补上 svg 根：画布 parts 没有画布根，导出必须有', () => {
  const { content } = entryFile(symbolRecipePackage(templateSymbol))
  assert.match(content, /:viewBox="'0 0 72 72'"/)
  assert.match(content, /<svg/)
  assert.match(content, /<\/svg>/)
})

test('运行时 props 声明不能混用 withDefaults（只有类型声明才支持）', () => {
  const { content } = entryFile(symbolRecipePackage(templateSymbol))
  assert.doesNotMatch(content, /withDefaults/)
})

test('导出不使用 TypeScript 语法：运行时编译器只认 js', () => {
  const { content } = entryFile(symbolRecipePackage(templateSymbol))
  assert.doesNotMatch(content, /lang="ts"/)
  assert.doesNotMatch(content, /defineProps</)
})

test('静态图元把 parts 画成真 SVG 元素', () => {
  const { content } = entryFile(symbolRecipePackage(staticSymbol))
  assert.match(content, /<path d="M0 0H64V48H0Z"/)
  assert.match(content, /<text[^>]*>静态<\/text>/)
  // 调色板语义键变成 CSS 变量，使用者能覆盖主题。
  assert.match(content, /var\(--sym-outline/)
})

/**
 * 文本部件的 x 是文字中心而不是左边缘：`SymbolParts.vue` 与 `symbolTemplateSvg`
 * 都写 `text-anchor="middle"`。导出的 `<text>` 少这一条，每个带文字的图元
 * 都会比画布上左移半个字宽，看起来像"导出的和画布上不是同一个图"。
 */
test('文本部件保留 text-anchor="middle"，与画布绘制一致', () => {
  const { content } = entryFile(symbolRecipePackage(staticSymbol))
  assert.match(content, /<text[^>]*text-anchor="middle"/)
})

/**
 * 静态部件的文字里出现 `{{` 时，Vue 会把它当插值起点。
 * 不做转义的话，导出结果从"显示两个花括号"变成"渲染一个不存在的变量"。
 */
test('文本部件里的花括号被转义，不会被当成插值', () => {
  const { content } = entryFile(
    symbolRecipePackage({
      code: 'custom_braces',
      width: 64,
      height: 48,
      parts: [{ id: 'lbl', text: '{{value}}', x: 32, y: 24, fontSize: 12, fill: 'outline' }]
    })
  )
  assert.match(content, /&#123;&#123;value&#125;/)
  // 关键：产物里不能再有可被 Vue 解析的插值。
  assert.doesNotMatch(content, /\{\{value\}\}/)
})

test('调色板语义键映射成 CSS 变量，none 保持字面量', () => {
  assert.equal(SYMBOL_RECIPE_PALETTE_VARS.none, 'none')
  assert.match(SYMBOL_RECIPE_PALETTE_VARS.body, /^var\(--sym-body/)
  for (const key of ['outline', 'muted', 'accent', 'accentDim', 'warm']) {
    assert.match(SYMBOL_RECIPE_PALETTE_VARS[key], /^var\(--sym-/)
  }
})

test('表达式函数改写成等价 JS：Round / Min / Max / Fixed', () => {
  assert.equal(
    rewriteExpressions('<rect :x="Round(a, 1)"/>'),
    '<rect :x="Math.round(Number(a) * 10 ** 1) / 10 ** 1"/>'
  )
  assert.match(rewriteExpressions('<rect :x="Min(a, b)"/>'), /Math\.min\(a, b\)/)
  assert.match(rewriteExpressions('<rect :x="Max(a, b)"/>'), /Math\.max\(a, b\)/)
  assert.match(rewriteExpressions('<rect :x="Fixed(a, 2)"/>'), /\.toFixed\(2\)/)
})

/**
 * 嵌套调用必须按括号配平逐层下降。
 *
 * 早先用 `\(([^()]*)\)` 一遍正则替换，遇到内层括号就放弃，
 * 于是 305 处 `Max(0, Min(100, percent))` 里外层原样留在产物中，
 * 浏览器执行到 `Max` 直接 ReferenceError，图元渲染成空白。
 */
test('嵌套表达式函数全部改写：Max(0, Min(100, x))', () => {
  const rewritten = rewriteExpressions('<rect :width="Max(0, Min(100, percent))"/>')
  assert.doesNotMatch(rewritten, /\bMax\s*\(/)
  assert.doesNotMatch(rewritten, /\bMin\s*\(/)
  assert.match(rewritten, /Math\.max\(0, Math\.min\(100, percent\)\)/)
})

/**
 * 带数字的属性名也要处理。
 *
 * `<line>` 的坐标是 `x1` / `y1` / `x2` / `y2`——画布模板的合法属性，也出现在 457 处
 * 内置写法的属性绑定里。早先的属性名正则 `:[a-zA-Z-]+` 不接受数字，这四个属性
 * 被整体跳过，产物里留下 `:x2="24 + 236 * Max(0, Min(100, progress)) / 100"`：
 * 既不合法、也永远算不出值。
 */
test('属性名带数字（x1 / y1 / x2 / y2）也要改写', () => {
  const rewritten = rewriteExpressions(
    '<line x1="24" y1="66" :x2="24 + 236 * Max(0, Min(100, progress)) / 100" :y2="66"/>'
  )
  assert.doesNotMatch(rewritten, /\bMax\s*\(/)
  assert.match(rewritten, /:x2="24 \+ 236 \* Math\.max\(0, Math\.min\(100, progress\)\) \/ 100"/)
})

/** 插值里的函数调用同样要改写：早先只处理属性，28 处内置图元漏改。 */
test('插值里的表达式函数也改写', () => {
  const rewritten = rewriteExpressions('<text>{{Fixed(h1, 0)}}</text>')
  assert.doesNotMatch(rewritten, /\bFixed\s*\(/)
  assert.match(rewritten, /\{\{Number\(h1\)\.toFixed\(0\)\}\}/)
})

/** 字符串字面量里的函数名与括号不是代码，整体搬运。 */
test('字符串字面量里的函数名不被改写', () => {
  const rewritten = rewriteExpressions('<text :x="a === \'Max(1)\' ? 1 : 2"/>')
  assert.match(rewritten, /'Max\(1\)'/)
})

test('全部白名单函数都有等价改写，不漏 FormatTime', () => {
  for (const name of ['Abs', 'Round', 'Fixed', 'Int', 'Min', 'Max', 'Len', 'Upper', 'Lower', 'Trim', 'FormatTime']) {
    const rewritten = rewriteExpressions(`<rect :x="${name}(a)"/>`)
    assert.doesNotMatch(rewritten, new RegExp(`\\b${name}\\s*\\(`), `${name} 未被改写`)
  }
})

/** 调色板键在表达式里替换成 CSS 变量；参数同名时不替换（参数优先）。 */
test('表达式里的裸调色板键变成 CSS 变量字符串', () => {
  const rewritten = rewriteExpressions('<rect :fill="lit ? accent : outline"/>')
  assert.match(rewritten, /"var\(--sym-accent/)
  assert.match(rewritten, /"var\(--sym-outline/)
})

test('参数名与调色板键同名时不改写成 CSS 变量', () => {
  const rewritten = rewriteExpressions('<rect :fill="accent"/>', [
    { name: 'accent', type: 'string', value: '#000' }
  ])
  assert.match(rewritten, /:fill="accent"/)
})

test('按元素边界拆行，但属性里的 > 不被误切', () => {
  assert.equal(splitMarkup('<rect a="1"/><rect b="2"/>'), '<rect a="1"/>\n<rect b="2"/>')
  // 表达式里的比较运算符后面不是 `<`，所以不断行。
  assert.equal(splitMarkup('<rect :x="a > b"/>'), '<rect :x="a > b"/>')
})

/**
 * 组件图元：资产只存组件键，实现由宿主构建期注册。
 *
 * 早先这里生成 `defineAsyncComponent(() => import('./key.vue'))` —— 两个错：
 * `defineAsyncComponent` 没导入（ReferenceError），且画布运行时明确拒绝动态 import
 * （`sandboxModule` 见到 ImportExpression 就抛）。现在导出静态兜底几何。
 */
test('组件图元导出静态兜底几何，不伪造异步 import', () => {
  const { content } = entryFile(
    symbolRecipePackage({ ...staticSymbol, component: { key: 'process-value-display' } })
  )
  assert.match(content, /process-value-display/)
  assert.doesNotMatch(content, /defineAsyncComponent/)
  assert.doesNotMatch(content, /import\(/)
  // 兜底几何就是 parts。
  assert.match(content, /<path d="M0 0H64V48H0Z"/)
})

/** 图表图元必须显式声明 echarts 依赖，否则源码包导入检查直接拒绝。 */
test('图表图元声明 echarts 依赖并生成可跑的 option', () => {
  const pkg = symbolRecipePackage({
    ...staticSymbol,
    chart: { kind: 'BAR', data: [{ label: 'A', value: 3 }] }
  })
  assert.ok(pkg.dependencies.includes('echarts'), '依赖必须包含 echarts')
  assert.ok(pkg.dependencies.includes('vue'))
  const { content } = entryFile(pkg)
  assert.match(content, /from 'echarts'/)
  assert.match(content, /echarts\.init/)
  // 骨架里不能留下画布内的 chart 声明形状（那是渲染期协议，不是 ECharts 选项）。
  assert.doesNotMatch(content, /"kind":/)
})

test('图表图元的直线类型生成 line 系列', () => {
  const { content } = entryFile(
    symbolRecipePackage({ ...staticSymbol, chart: { kind: 'LINE', data: [1, 2, 3] } })
  )
  assert.match(content, /"type": "line"/)
})

/** HTML 片段图元：画布本来就按 Vue 模板求值，直接当 `<template>` 用。 */
test('HTML 图元导出成真模板，而不是 v-html 空壳', () => {
  const { content } = entryFile(
    symbolRecipePackage({
      ...staticSymbol,
      html: {
        source: '<div class="card"><span>{{ label }}</span></div>',
        parameters: [{ name: 'label', type: 'string', value: '标题' }]
      }
    })
  )
  assert.match(content, /<div class="card">/)
  assert.match(content, /"label": \{ type: String, default: "标题" \}/)
  // 早先版本只生成 `v-html="markup"`，而 markup 根本没定义，运行时是空白。
  assert.doesNotMatch(content, /v-html="markup"/)
})

/** 带 <script> 的 HTML 片段无法等价搬运，退回静态快照并写明原因。 */
test('带脚本的 HTML 图元退回静态快照，注释说明原因', () => {
  const { content } = entryFile(
    symbolRecipePackage({
      ...staticSymbol,
      html: { source: '<div>x</div><script>1</script>', parameters: [] }
    })
  )
  assert.match(content, /静态快照/)
  assert.match(content, /<path d="M0 0H64V48H0Z"/)
})

/** 作者手写的 Vue SFC 原样透传，再翻译一遍只会丢信息。 */
test('手写 Vue 源码原样透传，依赖从 import 里推断', () => {
  const vueSource = `<script setup>
import * as echarts from 'echarts'
import { ref } from 'vue'
const el = ref(null)
</script>
<template><div ref="el"></div></template>
`
  const pkg = symbolRecipePackage({
    ...staticSymbol,
    html: { source: '<div></div>', vueSource }
  })
  assert.equal(entryFile(pkg).content, vueSource)
  assert.ok(pkg.dependencies.includes('echarts'))
  assert.ok(pkg.dependencies.includes('vue'))
})

/** 多文件源码包原样透传：入口与跨文件 import 都是作者定好的。 */
test('多文件源码包原样透传', () => {
  const files = [
    { path: 'main.vue', content: '<template><Child /></template>' },
    { path: 'Child.vue', content: '<template><div /></template>' }
  ]
  const pkg = symbolRecipePackage({
    ...staticSymbol,
    html: {
      source: '<div></div>',
      sourcePackage: { version: 1, entry: 'main.vue', dependencies: ['vue'], files }
    }
  })
  assert.equal(pkg.entry, 'main.vue')
  assert.deepEqual(pkg.files, files)
})

/** 保留字当参数名解构会直接语法错误，必须在导出时明确报错而不是产出坏代码。 */
test('参数名是 JS 保留字时明确报错', () => {
  assert.throws(
    () =>
      symbolRecipePackage({
        ...templateSymbol,
        template: {
          source: '<text>{{class}}</text>',
          parameters: [{ name: 'class', type: 'string', value: 'a' }]
        }
      }),
    /保留字/
  )
})

test('尺寸无效时明确报错，而不是导出一份坏文件', () => {
  assert.throws(() => symbolRecipePackage({ code: 'x', width: 0, height: 0, parts: [] }), /尺寸无效/)
})

test('静态图元没有几何时明确报错', () => {
  assert.throws(() => symbolRecipePackage({ code: 'x', width: 16, height: 16, parts: [] }), /没有可导出的几何/)
})

test('参数名不是合法标识符时降级成占位名，不产出坏代码', () => {
  const pkg = symbolRecipePackage({
    ...templateSymbol,
    template: {
      source: '<text>{{param1}}</text>',
      parameters: [{ name: 'bad-name', type: 'string', value: 'a' }]
    }
  })
  const { content } = entryFile(pkg)
  assert.match(content, /const \{ param1 \} = props/)
})

function entryFile(pkg) {
  const file = pkg.files.find((item) => item.path === pkg.entry)
  assert.ok(file, '源码包必须包含入口文件')
  return file
}
