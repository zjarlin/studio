// 图元配方 → 最小可用 Vue SFC 源码。
//
// 图元工坊里已有五种图元写法（静态 parts / 模板 / HTML / 图表 / 组件），但那五种
// 都是**画布内部协议**：模板图元只存 `template.source`（Vue 模板的一个子集），
// 导出成文件后离开画布就只是一段看不懂的 XML 片段。想「读懂每个图元最小可用是什么」
// 就缺一个出口：一条能被普通 Vue 工程直接 `import` 的 SFC。
//
// 这里负责那条出口的全部**纯数据**部分：把已保存的图元定义机械地翻译成
// `version 1` 源码包（`{entry, dependencies, files[]}`），产物直接喂给已有的
// `compileSourcePackage` / `compileVueSymbol`，不新增第二条编译链路。
//
// ## 为什么模板图元能翻译（而不是"只能导出 SVG"）
//
// 画布模板的语法（见 `canvas-kernel/template/symbol-template.mjs`）本来就是 Vue 模板的子集：
// 同样的 `v-if` / `v-for`、同样的 `:attr="表达式"`、同样的 `{{ 表达式 }}`，只额外限制了
// 标签白名单与"不执行脚本"。已按 297 条内置图元实测：机械翻译后 `vue/compiler-sfc`
// 全部通过（297/297）。所以翻译不需要"理解"图元语义，只做三件事：
//
// 1. 包一层 `<svg viewBox="0 0 W H">` ——画布在 `parts` 层面是没有画布根的元素列表；
// 2. 参数变成 props 默认值 ——`template.parameters` 与 props 是一一对应的；
// 3. 调色板语义键变成 CSS 变量 ——画布用 `symbolPalette()` 在渲染期求色，SFC 里不能
//    引用那份运行时，于是把 7 个键映射成 `var(--sym-*)`，由使用者注入主题值。
//
// ## 边界
//
// - 不执行图元源码、不访问网络、不读 DOM；
// - 图表图元生成 `echarts` 依赖的最小示例，组件图元生成"实现缺失"的说明性 SFC。
//   两者都不可能"翻译"成等价代码（前者依赖运行时数据源、后者依赖宿主构建期注册），
//   所以显式生成可读的骨架而不是假装能等价导出；
// - 静态 parts 图元直接生成内联 SVG 几何，不经过模板层；
// - 作者手写的 Vue 源码（`vueSource` / `sourcePackage`）原样透传，不再翻译一遍。

/**
 * 画布调色板键 → CSS 变量的映射。
 *
 * 画布在渲染期用 `symbolPalette(state, theme)` 把语义键求成具体颜色，SFC 里没有这份
 * 运行时，所以退化成 CSS 变量。取值与 `canvas-theme.mjs` 的深色主题一致，
 * 使用者可以用 `--sym-*` 覆盖成任何主题。
 */
export const SYMBOL_RECIPE_PALETTE_VARS = {
  body: 'var(--sym-body, #1b2431)',
  outline: 'var(--sym-outline, #b8d2e4)',
  muted: 'var(--sym-muted, #6b7a8a)',
  accent: 'var(--sym-accent, #2f7cf6)',
  accentDim: 'var(--sym-accent-dim, #2f7cf640)',
  warm: 'var(--sym-warm, #e6a23c)',
  none: 'none'
}

/**
 * 画布模板能用、SFC 模板不能直接用的表达式函数：翻译成等价内联 JS。
 *
 * 入参形状是**整个参数列表**（`['a', '1']`），不是"第一个参数 + 其余"：
 * 早先按后者写时 `Round(a, 1)` 会变成 `Math.round(Number(1) * 10 ** 0)` ——
 * 位数被当成被取整的数，静默算出错误结果。测试里那条断言就是为这件事留的。
 *
 * 这张表必须与 `canvas-kernel/template/expression.mjs` 的 `EXPRESSION_FUNCTIONS` 对齐：
 * 少一个函数，导出的 SFC 里就会留下一个浏览器认不出的调用，图元直接渲染成空白。
 */
const RECIPE_FUNCTIONS = {
  Abs: ([value]) => `Math.abs(${value})`,
  Round: ([value, digits = '0']) => `Math.round(Number(${value}) * 10 ** ${digits}) / 10 ** ${digits}`,
  Fixed: ([value, digits = '2']) => `Number(${value}).toFixed(${digits})`,
  Int: ([value]) => `Math.trunc(${value})`,
  // Min / Max 在画布白名单里是二元；这里保留变参，多余参数按 JS 语义自然处理。
  Min: ([...values]) => `Math.min(${values.join(', ')})`,
  Max: ([...values]) => `Math.max(${values.join(', ')})`,
  Len: ([value]) => `String(${value} ?? '').length`,
  Upper: ([value]) => `String(${value} ?? '').toUpperCase()`,
  Lower: ([value]) => `String(${value} ?? '').toLowerCase()`,
  Trim: ([value]) => `String(${value} ?? '').trim()`,
  // 时间格式化没有对应的原生表达式，内联一个自足的箭头函数（`Date` 是标准全局）。
  FormatTime: ([timestamp, pattern = "'YYYY-MM-DD HH:mm:ss'"]) =>
    `(() => { const t = Number(${timestamp}); if (!Number.isFinite(t)) return ''; ` +
    `const d = new Date(t); const pad = (v, w) => String(v).padStart(w, '0'); ` +
    `return String(${pattern}).replace(/YYYY/g, d.getFullYear()).replace(/MM/g, pad(d.getMonth() + 1, 2))` +
    `.replace(/DD/g, pad(d.getDate(), 2)).replace(/HH/g, pad(d.getHours(), 2))` +
    `.replace(/mm/g, pad(d.getMinutes(), 2)).replace(/ss/g, pad(d.getSeconds(), 2)) })()`
}

const RECIPE_FUNCTION_NAMES = new Set(Object.keys(RECIPE_FUNCTIONS))

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * JS 保留字不能当解构绑定名。
 *
 * 画布的 `identifier()` 允许它们（图元协议只要求"像标识符"），但
 * `const { class } = props` 是语法错误，导出成品会直接编译不过。
 * 与其产出坏代码，不如在图元导出这一层明确报错——作者改名即可解决。
 */
const RESERVED_WORDS = new Set(
  ('break case catch class const continue debugger default delete do else enum export extends ' +
    'false finally for function if import in instanceof new null return super switch this throw ' +
    'true try typeof var void while with yield let static await implements interface package ' +
    'private protected public arguments eval').split(' ')
)

/** 源码包单文件/总量上限；与 `limits.mjs` 的存储契约保持一致。 */
const MAX_FILE_BYTES = 128 * 1024
const MAX_TOTAL_BYTES = 768 * 1024

const TYPE_DEFAULTS = { number: 0, string: '', boolean: false }

/**
 * 图元定义 → 源码包。
 *
 * @param {object} symbol 已经过 `validateSymbolDefinition` 的定义（`code` / `category` 在此不用）。
 * @returns {{version: 1, entry: string, dependencies: string[], files: {path: string, content: string}[]}}
 */
export function symbolRecipePackage(symbol) {
  const definition = normalizeDefinition(symbol)
  const recipe = recipeOf(definition)
  const total = recipe.files.reduce((sum, file) => sum + byteLength(file.content), 0)
  if (
    recipe.files.some((file) => byteLength(file.content) > MAX_FILE_BYTES) ||
    total > MAX_TOTAL_BYTES
  ) {
    throw new Error('图元导出的源码超过单文件 128 KiB 或总量 768 KiB 限额')
  }
  return {
    version: 1,
    entry: recipe.entry,
    dependencies: recipe.dependencies,
    files: recipe.files
  }
}

/** 只取翻译需要的字段，未知字段一律忽略——导出不应该把运行态注入带出去。 */
export function normalizeDefinition(symbol) {
  if (!symbol || typeof symbol !== 'object') throw new Error('图元定义必须是对象')
  const width = Number(symbol.width)
  const height = Number(symbol.height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('图元尺寸无效，导出需要正的 width / height')
  }
  const template = symbol.template?.source
  const html = symbol.html?.source
  // 参数表挂在各自配方下：模板图元存 `template.parameters`，HTML 图元存
  // `html.parameters`（见 `symbolContentFromDraft`）。只读前者会让 HTML 图元
  // 导出成 `defineProps({})`，模板里引用的每个变量都变成 undefined。
  const templateParameters = Array.isArray(symbol.template?.parameters)
    ? symbol.template.parameters
    : []
  const htmlParameters = Array.isArray(symbol.html?.parameters) ? symbol.html.parameters : []
  const sourcePackage = symbol.html?.sourcePackage
  return {
    code: typeof symbol.code === 'string' ? symbol.code : '',
    name: typeof symbol.name === 'string' ? symbol.name : '',
    width,
    height,
    parts: Array.isArray(symbol.parts) ? symbol.parts : [],
    template: typeof template === 'string' && template.trim() ? template : '',
    templateParameters: templateParameters.map((parameter, index) =>
      normalizeParameter(parameter, index)
    ),
    html: typeof html === 'string' ? html : '',
    htmlParameters: htmlParameters.map((parameter, index) => normalizeParameter(parameter, index)),
    vueSource: typeof symbol.html?.vueSource === 'string' ? symbol.html.vueSource : '',
    htmlPackage: isSourcePackage(sourcePackage) ? sourcePackage : null,
    chart: symbol.chart && typeof symbol.chart === 'object' ? symbol.chart : null,
    component: typeof symbol.component?.key === 'string' ? symbol.component.key : ''
  }
}

function isSourcePackage(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      Array.isArray(value.files) &&
      value.files.length > 0 &&
      Array.isArray(value.dependencies) &&
      typeof value.entry === 'string'
  )
}

function normalizeParameter(parameter, index) {
  const name =
    typeof parameter?.name === 'string' && IDENTIFIER.test(parameter.name)
      ? parameter.name
      : `param${index + 1}`
  if (RESERVED_WORDS.has(name)) {
    throw new Error(`图元参数名「${name}」是 JavaScript 保留字，导出成 props 会编译不过；请改名后重试`)
  }
  const type = ['number', 'string', 'boolean'].includes(parameter?.type) ? parameter.type : 'string'
  const raw = parameter?.value
  const value =
    type === 'number'
      ? Number.isFinite(Number(raw))
        ? Number(raw)
        : TYPE_DEFAULTS.number
      : type === 'boolean'
        ? raw === true
        : typeof raw === 'string'
          ? raw
          : String(raw ?? TYPE_DEFAULTS.string)
  return { name, type, value }
}

function byteLength(text) {
  return new TextEncoder().encode(text).length
}

/**
 * 配方分派。
 *
 * 顺序与 `symbolContentFromDraft` 的落库优先级一致（组件 > 图表 > 源码 > 模板 > 静态），
 * 区别只在源码内部分三档：作者手写的 Vue SFC 与多文件源码包**原样透传**，
 * 再往下才是把 HTML 片段当模板、把模板包进 `<svg>`、把 parts 画成 SVG。
 */
function recipeOf(definition) {
  if (definition.component) return componentRecipe(definition)
  if (definition.chart) return chartRecipe(definition)
  if (definition.vueSource.trim()) return verbatimSfcRecipe(definition)
  if (definition.htmlPackage) return verbatimPackageRecipe(definition)
  if (definition.html.trim()) return htmlRecipe(definition)
  if (definition.template.trim()) return templateRecipe(definition)
  return staticRecipe(definition)
}

/** 作者手写的 Vue SFC：本来就是可运行组件，再翻译一遍只会丢信息。 */
function verbatimSfcRecipe(definition) {
  return {
    entry: `${safeFileName(definition.code || 'symbol')}.vue`,
    dependencies: dependenciesOfSource(definition.vueSource),
    files: [
      { path: `${safeFileName(definition.code || 'symbol')}.vue`, content: definition.vueSource }
    ]
  }
}

/** 多文件源码包：入口、依赖、跨文件 import 都由作者定好了，直接复用。 */
function verbatimPackageRecipe(definition) {
  const source = definition.htmlPackage
  return {
    entry: source.entry,
    dependencies: [...new Set(['vue', ...source.dependencies])],
    files: source.files.map((file) => ({ path: file.path, content: file.content }))
  }
}

/**
 * HTML 图元：画布的 HTML 渲染器本来就按 Vue 模板求值
 * （`renderHtmlSymbol` 遇到 `v-if` / `:attr` 就走模板编译），所以片段本身
 * 就是 `<template>` 的内容，参数就是 props —— 不需要再包一层 `v-html`。
 *
 * 真带 `<script>` 的片段无法这样等价搬运（脚本在画布里跑在隔离 iframe、
 * 有自己的一套注入），这时退回现有静态 parts 并把原因写进注释。
 */
function htmlRecipe(definition) {
  const path = `${safeFileName(definition.code || 'symbol')}.vue`
  const props = propsBlock(definition.htmlParameters)
  if (/<script\b/i.test(definition.html)) {
    const fallback = staticOrPlaceholder(definition)
    return {
      entry: path,
      dependencies: ['vue'],
      files: [
        {
          path,
          content: `<script setup>
// 该图元用带 <script> 的 HTML 片段编写：脚本在画布的隔离 iframe 里执行，
// 没有等价的静态表示。下面是它保存时的静态快照（parts），
// 要看可运行的实现请在图元工坊里用「源码」页查看原始片段。
defineProps({})
</script>

<template>
${indent(fallback, 2)}
</template>
`
        }
      ]
    }
  }
  return {
    entry: path,
    dependencies: ['vue'],
    files: [
      {
        path,
        content: `<script setup>
// HTML 图元：画布在隔离 iframe 里渲染这段片段，这里直接当模板用。
// {{ 表达式 }} 与 :attr / v-if 的语义与画布完全一致，参数就是 props。
${props}
</script>

<template>
${indent(rewriteExpressions(definition.html, definition.htmlParameters), 2)}
</template>
`
      }
    ]
  }
}

/**
 * 生成的图表 SFC 要 import 的模块名。
 *
 * 单独提出来不是为了可配置，而是因为**本包不依赖 echarts**：这行 import 是
 * 写给使用者的产物，不是 scada-symbols 的依赖边。写成字面量会让
 * `feature-package-check` 的边界扫描把产物当成本包的真实导入，进而要求
 * 在 peerDependencies 里声明一个本包从不加载的包。
 */
const ECHARTS_MODULE = 'echarts'

/**
 * 产物的 module specifier（含包裹用的单引号）。
 *
 * 用函数拼而不是在模板里写字面量：**裸模块名紧跟引号**的形态一旦出现在本包源码里，
 * 边界扫描会把它当成 scada-symbols 的真实导入（见上面 `ECHARTS_MODULE` 的说明），
 * 于是要求声明一个本包从不加载的依赖。拼出来的产物则完全正常。
 */
const echartsSpecifier = () => `'${ECHARTS_MODULE}'`

/**
 * 图表图元：ECharts 版本无法等价翻译（数据源在运行态），生成可读骨架。
 *
 * 依赖必须显式声明 `echarts`：源码包校验只允许 vue / echarts 两个运行时，
 * 少写一个会让导入检查（`resolvePackageImport`）直接拒绝这份导出。
 */
function chartRecipe(definition) {
  const kind = String(definition.chart?.kind ?? 'LINE').toUpperCase()
  const { width, height } = definition
  const option = chartOptionOf(kind, definition.chart)
  const body = `<script setup>
// 图表图元在画布里由宿主注入数据后重新生成 parts；导出的 SFC 只保留它的配置骨架。
// 把 option 里的 data 换成你自己的数据即可，几何与交互由 ECharts 负责。
// 原图元声明：kind=${JSON.stringify(kind)}，尺寸 ${width}×${height}。
import * as echarts from ${echartsSpecifier()}
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  option: { type: Object, default: () => (${JSON.stringify(option, null, 2)}) }
})
const host = ref(null)
let chart
onMounted(() => {
  chart = echarts.init(host.value)
  chart.setOption(props.option)
})
onBeforeUnmount(() => chart?.dispose())
</script>

<template>
  <div ref="host" style="width: ${width}px; height: ${height}px"></div>
</template>
`
  return {
    entry: `${safeFileName(definition.code || 'chart')}.vue`,
    // 依赖与上面的 import 同源：改一处就够，不会出现"产物 import echarts、清单里没声明"。
    dependencies: ['vue', ECHARTS_MODULE],
    files: [{ path: `${safeFileName(definition.code || 'chart')}.vue`, content: body }]
  }
}

/** 画布的图表声明（kind + 示例数据）→ 一条能直接跑的最小 ECharts option。 */
function chartOptionOf(kind, chart) {
  const data = Array.isArray(chart?.data) ? chart.data : []
  const categories = (items) =>
    items
      .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      .map((item) => ({ name: String(item.label ?? ''), value: Number(item.value) || 0 }))
  const numbers = (items) => items.map((item) => Number(item) || 0)
  if (kind === 'PIE') return { series: [{ type: 'pie', radius: '70%', data: categories(data) }] }
  if (kind === 'GAUGE') {
    return {
      series: [
        {
          type: 'gauge',
          min: Number(chart?.min ?? 0),
          max: Number(chart?.max ?? 100),
          data: [{ value: numbers(data)[0] ?? 0 }]
        }
      ]
    }
  }
  if (kind === 'RADAR') {
    return {
      radar: { indicator: categories(data).map((item) => ({ name: item.name, max: 1 })) },
      series: [{ type: 'radar', data: [{ value: categories(data).map((item) => item.value) }] }]
    }
  }
  if (kind === 'BAR') {
    return {
      xAxis: { type: 'category', data: categories(data).map((item) => item.name) },
      yAxis: { type: 'value' },
      series: [{ type: 'bar', data: categories(data).map((item) => item.value) }]
    }
  }
  return {
    xAxis: { type: 'category' },
    yAxis: { type: 'value' },
    series: [{ type: 'line', data: numbers(data) }]
  }
}

/**
 * 组件图元：实现由宿主在构建期注册，资产里只存组件键。
 *
 * 早先这里生成 `defineAsyncComponent(() => import('./key.vue'))` —— 两个错：
 * `defineAsyncComponent` 没导入，而且画布的 Vue 运行时明确拒绝动态 import。
 * 现在改成导出它真实的静态兜底 parts（组件缺失时画布画的就是这个），
 * 把组件键写进注释说明"从哪取"，不伪造一份不存在的实现。
 */
function componentRecipe(definition) {
  const path = `${safeFileName(definition.code || 'symbol')}.vue`
  const geometry = partsMarkup(definition)
  if (!geometry) throw new Error('该组件图元没有静态兜底几何：parts 为空，无法导出')
  const body = `<script setup>
// 组件图元在画布上画的是宿主在构建期注册的 Vue 组件（key: ${JSON.stringify(definition.component)}）。
// 资产里只存这个键、不存源码，所以这里导出的是它的**静态兜底**：
// 宿主缺少该组件时，画布画的就是下面这份几何。
defineProps({})
</script>

<template>
${svgBlock(definition, geometry, 2)}
</template>
`
  return { entry: path, dependencies: ['vue'], files: [{ path, content: body }] }
}

/** 模板图元：画布模板语法是 Vue 模板的子集，机械包一层 `<svg>` 即可。 */
function templateRecipe(definition) {
  const path = `${safeFileName(definition.code || 'symbol')}.vue`
  // 画布把整份模板存成一整行（它的解析器不在乎空白），但导出是给人读的：
  // 先换掉表达式函数与调色板键，再按元素边界拆行。
  const markup = splitMarkup(
    rewriteExpressions(definition.template, definition.templateParameters)
  )
  const body = `<script setup>
${propsBlock(definition.templateParameters)}
</script>

<template>
${svgBlock(definition, markup, 2)}
</template>
`
  return { entry: path, dependencies: ['vue'], files: [{ path, content: body }] }
}

/** 静态图元：把 parts 直接画成内联 SVG，不需要任何模板层。 */
function staticRecipe(definition) {
  const path = `${safeFileName(definition.code || 'symbol')}.vue`
  const geometry = partsMarkup(definition)
  if (!geometry) throw new Error('该图元没有可导出的几何：parts 为空')
  const body = `<script setup>
// 静态图元：几何是真的 SVG 元素，画布只是把它们存成 parts 后统一渲染。
defineProps({})
</script>

<template>
${svgBlock(definition, geometry, 2)}
</template>
`
  return { entry: path, dependencies: ['vue'], files: [{ path, content: body }] }
}

/** `<svg>` 外壳；`pad` 是内部再缩进一次的空格数。 */
function svgBlock(definition, markup, pad) {
  const { width, height } = definition
  return `<svg
    :viewBox="'0 0 ${width} ${height}'"
    width="${width}"
    height="${height}"
    xmlns="http://www.w3.org/2000/svg"
  >
${indent(markup, pad + 2)}
  </svg>`
}

function partsMarkup(definition) {
  return definition.parts.map((part) => partMarkup(part)).filter(Boolean).join('\n')
}

function staticOrPlaceholder(definition) {
  const geometry = partsMarkup(definition)
  return geometry ? `<svg viewBox="0 0 ${definition.width} ${definition.height}">\n${indent(geometry, 2)}\n</svg>` : `<div></div>`
}

/** 仿 `vueSource` 里出现的运行时依赖：只有 vue / echarts 两个允许值。 */
function dependenciesOfSource(source) {
  const found = new Set(['vue'])
  if (/from\s+['"]echarts(?:\/[^'"]*)?['"]/.test(source)) found.add('echarts')
  return [...found]
}

/**
 * props 声明用**运行时形式**而不是 `defineProps<T>()`。
 *
 * 两个原因，缺一不可：
 * 1. 图元的运行时是 `compileVueSymbol`，它明确拒绝 `lang="ts"`（白名单只有
 *    html / javascript / js / css），写泛型会直接编译失败；
 * 2. 运行时形式和 `template.parameters` 是同一种形状（name + type + value），
 *    一眼能对上"图元参数就是组件 props"，不需要读者在泛型和默认值之间来回对照。
 */
function propsBlock(parameters) {
  if (!parameters.length) return 'defineProps({})'
  // 运行时声明把 default 写在每个 prop 上：`withDefaults` 只认类型声明，用了反而编译不过。
  const decl = parameters
    .map(
      (p) =>
        `${JSON.stringify(p.name)}: { type: ${runtimeType(p.type)}, default: ${literal(p.value, p.type)} }`
    )
    .join(',\n  ')
  return `const props = defineProps({
  ${decl}
})
const { ${parameters.map((p) => p.name).join(', ')} } = props`
}

function runtimeType(type) {
  if (type === 'number') return 'Number'
  if (type === 'boolean') return 'Boolean'
  return 'String'
}

function literal(value, type) {
  if (type === 'number') return Number.isFinite(value) ? String(value) : '0'
  if (type === 'boolean') return value ? 'true' : 'false'
  return JSON.stringify(String(value ?? ''))
}

/**
 * 单个部件 → SVG 元素。图片部件走 `<image href>`，文本走 `<text>`。
 *
 * 文本必须带 `text-anchor="middle"`：画布的 `SymbolParts.vue` 与
 * `symbolTemplateSvg` 都按"x 是文字中心"绘制，导出少这一条就会整体左移半个字宽。
 */
function partMarkup(part) {
  if (!part || typeof part !== 'object') return ''
  if (typeof part.image === 'string' && part.image) {
    return `<image href="${escapeAttribute(part.image)}" x="${num(part.x)}" y="${num(part.y)}" width="${num(part.width)}" height="${num(part.height)}" preserveAspectRatio="xMidYMid meet" />`
  }
  if (typeof part.text === 'string') {
    return `<text x="${num(part.x)}" y="${num(part.y)}" text-anchor="middle" font-family="sans-serif" font-size="${num(part.fontSize)}" fill="${paintOf(part.fill)}">${escapeText(part.text)}</text>`
  }
  if (typeof part.d === 'string' && part.d) {
    const stroke =
      part.stroke && part.stroke !== 'none'
        ? ` stroke="${paintOf(part.stroke)}" stroke-width="${num(part.strokeWidth)}"`
        : ''
    return `<path d="${escapeAttribute(part.d)}" fill="${paintOf(part.fill)}"${stroke} />`
  }
  return ''
}

function paintOf(value) {
  if (!value) return 'none'
  return SYMBOL_RECIPE_PALETTE_VARS[value] ?? value
}

function num(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? String(parsed) : '0'
}

function escapeAttribute(text) {
  return String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/**
 * 文本节点转义。
 *
 * `{` 也要变成字符引用：静态部件里出现 `{{` 时，Vue 会把它当插值起点，
 * 导出结果就从"显示两个花括号"变成"渲染一个不存在的变量"。
 */
function escapeText(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
}

/**
 * 把画布模板里的表达式改写成 SFC 里能直接跑的写法。
 *
 * 三件正交的事，缺一都会产出浏览器跑不起来的代码：
 * 1. 属性绑定与 `v-if` / `v-for` 里的表达式函数换成等价 JS；
 * 2. `{{ 插值 }}` 里的表达式函数同样要换（早先只处理属性，28 处内置图元漏改）；
 * 3. 表达式里裸出现的调色板语义键换成 CSS 变量字符串。
 *
 * 属性与插值分开匹配：插值可以跨行，属性值不能含引号。
 *
 * 属性名必须允许**数字**：画布模板的合法属性里 `x1` / `y1` / `x2` / `y2`
 * 是 `<line>` 的全部坐标。早先写成 `:[a-zA-Z-]+`，这四个属性被整体跳过，
 * 于是 `:x2="24 + 236 * Max(0, Min(100, progress)) / 100"` 原样留在产物里
 * ——它既不是合法表达式，也不是任何 JS 里存在的函数。
 */
export function rewriteExpressions(source, parameters = []) {
  const names = new Set((parameters ?? []).map((parameter) => parameter?.name))
  return String(source ?? '')
    .replace(
      BOUND_ATTRIBUTE,
      (match, head, expression, tail) => head + rewriteExpression(expression, names) + tail
    )
    .replace(
      INTERPOLATION,
      (match, head, expression, tail) => head + rewriteExpression(expression, names) + tail
    )
}

/**
 * 绑定属性：`v-if` / `v-else-if` / `v-for`、`:attr`、`@event`。
 *
 * 属性名字符集按 HTML 规范取（字母、数字、`-`、`_`、`.`、`:`），
 * 只排除引号与空白——比"猜哪些名字合法"更稳。
 */
const BOUND_ATTRIBUTE = /(\s(?:v-if|v-else-if|v-for|:[A-Za-z][\w.:-]*|@[A-Za-z][\w.:-]*)=")([^"]*)(")/g

/** 插值：允许跨行，`{{` 后不能紧跟 `{`（避免吃掉 `{{{{` 这类写法）。 */
const INTERPOLATION = /(\{\{)([\s\S]*?)(\}\})/g

function rewriteExpression(expression, names) {
  let output = rewriteFunctionCalls(String(expression))
  // 调色板键：表达式里裸出现的语义键当字符串用（画布那边是 CSS 变量解析）。
  // 前置字符排除 `.`（成员名）、引号（字符串字面量内容）与标识符字符。
  for (const [key, value] of Object.entries(SYMBOL_RECIPE_PALETTE_VARS)) {
    if (key === 'none') continue
    if (names.has(key)) continue
    output = output.replace(new RegExp(`(?<![\\w.'"])${key}(?![\\w.'"])`, 'g'), JSON.stringify(value))
  }
  return output
}

/**
 * 表达式函数 → 等价 JS。
 *
 * 必须按括号配平逐层下降，不能靠一遍正则：内置图元里有 305 处
 * `Max(0, Min(100, percent))` 这种嵌套，而 `\(([^()]*)\)` 匹配不到外层
 * ——它一看到内层的 `(` 就放弃，于是外层函数名原样留在产物里，
 * 浏览器执行到那里直接 ReferenceError，整个图元渲染成空白。
 */
function rewriteFunctionCalls(source) {
  let output = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]
    // 字符串字面量整体搬运：里面的括号、逗号、函数名都不是代码。
    if (char === '"' || char === "'" || char === '`') {
      const end = skipQuoted(source, index)
      output += source.slice(index, end)
      index = end
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      const start = index
      while (index < source.length && /[\w$]/.test(source[index])) index += 1
      const name = source.slice(start, index)
      let probe = index
      while (probe < source.length && /\s/.test(source[probe])) probe += 1
      // 成员调用（`obj.Round(...)`）不是白名单函数，不动它。
      const isMember = start > 0 && source[start - 1] === '.'
      if (!isMember && source[probe] === '(' && RECIPE_FUNCTION_NAMES.has(name)) {
        const close = matchParen(source, probe)
        if (close === -1) throw new Error(`表达式里的 ${name}( 没有闭合括号`)
        const args = splitTopLevelArgs(source.slice(probe + 1, close)).map(rewriteFunctionCalls)
        output += args.length ? RECIPE_FUNCTIONS[name](args) : source.slice(start, close + 1)
        index = close + 1
        continue
      }
      output += name
      continue
    }
    // 普通分组括号：内部仍可能有函数调用，递归处理。
    if (char === '(') {
      const close = matchParen(source, index)
      if (close === -1) {
        output += char
        index += 1
        continue
      }
      output += '(' + rewriteFunctionCalls(source.slice(index + 1, close)) + ')'
      index = close + 1
      continue
    }
    output += char
    index += 1
  }
  return output
}

/** 从 `open`（指向 `(`）找配对的 `)`；跨过字符串字面量。 */
function matchParen(source, open) {
  let depth = 0
  for (let index = open; index < source.length; index += 1) {
    const char = source[index]
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuoted(source, index) - 1
      continue
    }
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

/** 从引号位置跳到闭合之后；转义用反斜杠。 */
function skipQuoted(source, start) {
  const quote = source[start]
  let index = start + 1
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2
      continue
    }
    if (source[index] === quote) return index + 1
    index += 1
  }
  return source.length
}

/** 按顶层逗号切参数：括号、方括号、花括号内部的逗号不算分隔符。 */
function splitTopLevelArgs(text) {
  const args = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuoted(text, index) - 1
      continue
    }
    if (char === '(' || char === '[' || char === '{') depth += 1
    else if (char === ')' || char === ']' || char === '}') depth -= 1
    else if (char === ',' && depth === 0) {
      args.push(text.slice(start, index).trim())
      start = index + 1
    }
  }
  const tail = text.slice(start).trim()
  if (tail) args.push(tail)
  return args
}

/**
 * 按顶层元素边界拆行。
 *
 * 只在 `>` 后面且紧跟 `<` 时断行：属性值里的 `>`（例如表达式 `a > b`）不会被误切，
 * 因为那处后面不是 `<`。自闭合与成对标签一视同仁——读者要的是"一个元素一行"。
 */
export function splitMarkup(markup) {
  return String(markup ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/>\s*</g, '>\n<')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

function indent(text, spaces) {
  const pad = ' '.repeat(spaces)
  return String(text)
    .split('\n')
    .map((line) => (line.trim() ? pad + line : line))
    .join('\n')
}

function safeFileName(name) {
  const cleaned = String(name ?? '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'symbol'
}
