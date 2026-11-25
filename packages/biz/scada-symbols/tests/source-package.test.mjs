import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import ts from 'typescript'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compileSourcePackage, validateSourcePackage, resolvePackageImport, SourcePackageError } from '../frontend/graphics/symbol-source-package/index.mjs'
import { SOURCE_COMPILE_LIMITS } from '../frontend/graphics/symbol-source-package/limits.mjs'

const pkg = (files, entry = 'Main.vue', dependencies = ['vue']) => ({
  version: 1, entry, dependencies,
  files: Object.entries(files).map(([path, content]) => ({ path, content }))
})
const minimal = () => pkg({ 'Main.vue': '<template><div>正常</div></template>' })
const compile = (value, extra = {}) => compileSourcePackage(value, {
  typescript: ts, vueRuntime: 'const Vue = globalThis.__vue;', ...extra
})
const rejects = (run, code, file) => assert.throws(run, (error) => {
  assert.ok(error instanceof SourcePackageError)
  assert.equal(error.diagnostic.code, code)
  if (file) {
    assert.equal(error.diagnostic.file, file)
  }
  return true
})

// 执行完整生成脚本，再用真实 Vue 服务端渲染组件树；不是比对拼接字符串。
async function execute(html) {
  let render
  let update
  let ready = false
  const events = []
  const facade = { ...Vue, createApp: (root) => {
    render = root.render
    return { config: {}, mount: (target) => assert.equal(target, '#symbol-vue-root') }
  } }
  const context = vm.createContext({
    __vue: facade, window: {},
    scada: { ready: () => { ready = true }, onMessage: (handler) => { update = handler }, emitComponent: (event, args) => events.push({ event, args }) }
  })
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1]
  new vm.Script(script).runInContext(context, { timeout: 2000 })
  assert.equal(ready, true)
  const snapshot = () => renderToString(Vue.createSSRApp({ render }))
  return { snapshot, update, context, events, vnode: () => render() }
}

test('Vue SFC + TS + JS + 子组件 + CSS 的产物实际执行并响应输入', async () => {
  const source = pkg({
    'Main.vue': `<script setup lang="ts">
import Child from './parts/Child.vue'
import { twice } from './logic'
import './theme.css'
defineProps<{ value: number }>()
</script><template><Child :count="twice(value)" /></template><style scoped>.main{color:red}</style>`,
    'parts/Child.vue': `<script setup lang="ts">defineProps<{count:number}>()</script><template><strong>{{count}}</strong></template>`,
    'logic.ts': `import { factor } from './factor.js'; export const twice = (n: number): number => n * factor`,
    'factor.js': 'export const factor = 2;',
    'theme.css': 'strong{color:rgb(20,30,40)}'
  })
  const result = compile(source)
  const runtime = await execute(result.html)
  assert.match(await runtime.snapshot(), />84<\/strong>/)
  runtime.update({ value: 9 })
  assert.match(await runtime.snapshot(), />18<\/strong>/)
  assert.match(result.html, /strong\{color:rgb\(20,30,40\)\}/)
  assert.match(result.html, /data-v-source-/)
  const child = await execute(compile(source, { previewEntry: 'parts/Child.vue' }).html)
  child.update({ count: 5 })
  assert.match(await child.snapshot(), />5<\/strong>/)
})

test('普通 script、重导出与 mjs 默认导出保留执行语义', async () => {
  const source = pkg({
    'Main.vue': `<script>import {label} from './barrel'; export default {data: () => ({label})}</script><template><p>{{label}}</p></template>`,
    'barrel.ts': `export {default as label} from './label.mjs'`,
    'label.mjs': `export default '已执行模块'`
  })
  assert.match(await (await execute(compile(source).html)).snapshot(), /已执行模块/)
})

test('组件参数完整快照更新并移除旧值，声明事件保留原参数', async () => {
  const source = pkg({
    'Main.vue': '<script setup>defineProps({address:{type:Object,required:true},hint:{default:"默认提示"}});defineEmits(["change","update:address"])</script><template><p>{{address.offset}}/{{hint}}</p></template>'
  })
  const runtime = await execute(compile(source, { previewInputs: { address: { offset: 7 }, hint: '预览' } }).html)
  assert.match(await runtime.snapshot(), /7\/预览/)
  runtime.update({ componentProps: { address: { offset: 18 }, hint: '节点' } })
  assert.match(await runtime.snapshot(), /18\/节点/)
  runtime.update({ componentProps: { address: { offset: 19 } } })
  assert.match(await runtime.snapshot(), /19\/默认提示/)
  assert.equal(runtime.vnode().props.componentProps, undefined)
  runtime.vnode().props.onChange({ offset: 20 }, '键盘')
  runtime.vnode().props['onUpdate:address']({ offset: 21 })
  assert.equal(runtime.events[0].event, 'change')
  assert.deepEqual(JSON.parse(JSON.stringify(runtime.events[0].args)), [{ offset: 20 }, '键盘'])
  assert.equal(runtime.events[1].event, 'update:address')
  assert.throws(() => runtime.update({ componentProps: [] }), /JSON 对象/)
  assert.throws(() => runtime.update({ componentProps: JSON.parse('{"__proto__":{}}') }), /保留字段/)
  runtime.update({ componentProps: {} })
  assert.match(await runtime.snapshot(), /请配置必填组件参数：address/)
  runtime.update({ componentProps: { address: { offset: 22 } } })
  assert.match(await runtime.snapshot(), /22\/默认提示/)
})

test('mjs 不能泄漏原生 export 到模块工厂', async () => {
  const source = pkg({
    'Main.vue': `<script setup>import { value } from './value.mjs'</script><template>{{value}}</template>`,
    'value.mjs': 'export const value = 123'
  })
  const output = compile(source)
  assert.match(await (await execute(output.html)).snapshot(), /123/)
})

test('路径、重复、缺失入口、内容与字节限额负样本', () => {
  for (const path of ['../Main.vue', '/Main.vue', 'a//Main.vue', 'a/../Main.vue', 'a\\Main.vue', '%2e.vue']) {
    rejects(() => validateSourcePackage(pkg({ [path]: '' }, path)), 'PATH')
  }
  rejects(() => validateSourcePackage({ ...minimal(), unexpected: true }), 'PACKAGE')
  const unknownFileField = minimal()
  unknownFileField.files[0].url = 'https://example.com'
  rejects(() => validateSourcePackage(unknownFileField), 'PACKAGE')
  const duplicate = minimal()
  duplicate.files.push(duplicate.files[0])
  rejects(() => validateSourcePackage(duplicate), 'DUPLICATE', 'Main.vue')
  rejects(() => validateSourcePackage({ ...minimal(), entry: 'Absent.vue' }), 'ENTRY')
  rejects(() => validateSourcePackage(pkg({ 'Main.vue': null })), 'CONTENT')
  rejects(() => validateSourcePackage(pkg({ 'Main.vue': '中'.repeat(50000) })), 'LIMIT')
  rejects(() => validateSourcePackage({ ...minimal(), dependencies: ['vue', 'vue'] }), 'DEPENDENCY')
  rejects(() => validateSourcePackage({ ...minimal(), dependencies: ['vue', 'axios'] }), 'DEPENDENCY')
})

test('包内路径解析拒绝穿越、绝对路径、缺失和歧义', () => {
  const source = pkg({ 'Main.vue': '', 'x.ts': '', 'x.js': '', 'parts/Child.vue': '' })
  assert.deepEqual(resolvePackageImport(source, 'parts/Child.vue', '../Main.vue'), { kind: 'file', id: 'Main.vue' })
  for (const specifier of ['https://example.com/a.js', '@/config', '/x.ts', './x.ts?raw', './%78.ts', 'axios']) {
    rejects(() => resolvePackageImport(source, 'Main.vue', specifier), 'IMPORT')
  }
  rejects(() => resolvePackageImport(source, 'Main.vue', '../x.ts'), 'PATH')
  rejects(() => resolvePackageImport(source, 'Main.vue', './missing'), 'IMPORT')
  rejects(() => resolvePackageImport(source, 'Main.vue', './x'), 'IMPORT')
})

test('128份源文件依赖完整执行，129份拒绝且UTF8总字节预算不变', async () => {
  const files = { 'Main.vue': '<script setup>import value from "./part0.ts"</script><template><strong>{{value}}</strong></template>' }
  for (let index = 0; index < 127; index++) {
    files[`part${index}.ts`] = index === 126 ? 'export default 1' : `import next from './part${index + 1}.ts'; export default next + 1`
  }
  const source = pkg(files)
  assert.equal(source.files.length, 128)
  assert.match(await (await execute(compile(source).html)).snapshot(), /<strong[^>]*>127<\/strong>/)
  rejects(() => validateSourcePackage({ ...source, files: [...source.files, { path: 'extra.ts', content: '' }] }), 'LIMIT')
  const boundary = pkg({ 'Main.vue': '中'.repeat(43690) + 'ab', ...Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`part${index}.ts`, 'x'.repeat(131072)])) })
  assert.equal(validateSourcePackage(boundary).files.length, 6)
  rejects(() => validateSourcePackage({ ...boundary, files: [...boundary.files, { path: 'over.ts', content: 'x' }] }), 'LIMIT')
})

test('样式里的 url() 与 @import 原样保留（运行时文档会真的去加载）', () => {
  const withStyle = css => pkg({ 'Main.vue': '<script setup>import "./theme.css"</script><template><svg><defs><filter id="elCarouselHorizontal" /></defs></svg></template>', 'theme.css': css })
  // 本地标识、远程地址、协议相对地址、转义选择器：全部保留。
  // 早先这些都被判成「未解析的资源引用」，于是 `background-image:url(https://cdn/…)`
  // 这种最常见的一行样式存不进图元库。
  const values = [
    'url(#elCarouselHorizontal)',
    'url("https://example.test/a.svg#clip")',
    'url(/a.svg#clip)',
    'url(//example.test/a.svg#clip)',
    'url("#local/clip")',
    'url(".\\\\23 local")',
    'url(#good) url(https://example.test/b.svg)'
  ]
  for (const value of values) {
    const css = `.x{filter:${value}}`
    assert.ok(compile(withStyle(css)).html.includes(css), value)
  }
  // 真语法错误仍然报（`p{` 缺右花括号）。
  rejects(() => compile(withStyle('p{')), 'COMPILE', 'theme.css')
})

test('非法导入、循环、动态执行与编译错误有文件诊断', () => {
  const withModule = (code) => pkg({
    'Main.vue': `<script setup>import './logic.ts'</script><template><span>ok</span></template>`,
    'logic.ts': code
  })
  for (const code of [`import(packageName)`, `import type X = require('vue')`, `import x from 'https://example.com/x.js'`, `export * from 'axios'`]) {
    rejects(() => compile(withModule(code)), 'IMPORT', 'logic.ts')
  }
  // `eval` / `new Function` 是作者自由：运行时文档不限制任意代码。
  // 只有 `require` 报错 —— 那是编译模型没有的能力（工厂注入的 require 只认
  // 编译期已解析的说明符），不是安全边界。
  for (const code of [`eval('1')`, `new Function('return 1')`]) {
    assert.ok(compile(withModule(code)).html.includes('return 1') || compile(withModule(code)).html.length > 0)
  }
  rejects(() => compile(withModule(`require('vue')`)), 'EXECUTION', 'logic.ts')
  rejects(() => compile(withModule(`await Promise.resolve()`)), 'MODULE', 'logic.ts')
  rejects(() => compile(withModule(`import * as echarts from 'echarts'`)), 'DEPENDENCY', 'logic.ts')
  rejects(() => compile(withModule('const x: number = ;')), 'SYNTAX', 'logic.ts')
  rejects(() => compile(pkg({ 'Main.vue': '<script setup>import \'./bad.css\'</script><template><div /></template>', 'bad.css': 'p{' })), 'COMPILE', 'bad.css')
  rejects(() => compile(pkg({ 'Main.vue': '<template><div></template>' })), 'COMPILE', 'Main.vue')
  // 外链 @import 不再报错：运行时文档会真的去加载它。
  assert.ok(compile(pkg({ 'Main.vue': '<template><div /></template><style>@import "https://example.com/x";</style>' })).html.includes('@import'))
})

test('HTML raw-text 不能由源码字符串提前关闭', async () => {
  const source = pkg({
    'Main.vue': `<script setup>import text from './text.js'</script><template><p>{{text}}</p></template>`,
    'text.js': `export default ${JSON.stringify('</script><script>unexpected()</script>')}`
  })
  const result = compile(source)
  assert.equal((result.html.match(/<script>/g) ?? []).length, 2)
  assert.equal((result.html.match(/<\/script>/g) ?? []).length, 1)
  const runtime = await execute(result.html)
  assert.match(await runtime.snapshot(), /&lt;\/script&gt;/)
})

test('外部 script/template/style src 保持包内相对依赖与样式', async () => {
  const source = pkg({
    'Main.vue': '<script src="./parts/options.ts"></script><template src="./view.html"></template><style scoped src="./theme.css"></style>',
    'parts/options.ts': `import {value} from './value'; export default {data:()=>({value})}`,
    'parts/value.ts': 'export const value: string = "external-blocks"',
    'view.html': '<strong>{{value}}</strong>',
    'theme.css': 'strong{color:rgb(1,2,3)}'
  })
  const result = compile(source)
  assert.match(await (await execute(result.html)).snapshot(), /external-blocks/)
  assert.ok(result.files.includes('view.html'))
  assert.ok(result.files.includes('theme.css'))
  assert.match(result.html, /color:rgb\(1,2,3\)/)
  rejects(() => compile(pkg({ 'Main.vue': '<template src="https://example.com/template.html" />' })), 'IMPORT')
})

test('静态模块循环与字面量动态 import 通过内联缓存惰性加载', async () => {
  const source = pkg({
    'Main.vue': `<script setup>import {read} from './a.mjs'; import './probe.ts'</script><template>{{read()}}</template>`,
    'a.mjs': `import {value} from './b.mjs'; export const prefix='safe-'; export function read(){return value()}`,
    'b.mjs': `import {prefix} from './a.mjs'; export function value(){return prefix+'cycle'}`,
    'probe.ts': `window.pending = import('./lazy.mjs').then(module => {window.lazy = module.value})`,
    'lazy.mjs': 'export const value = 123'
  })
  const runtime = await execute(compile(source).html)
  await runtime.context.window.pending
  assert.equal(runtime.context.window.lazy, 123)
  assert.match(await runtime.snapshot(), /safe-cycle/)
})

test('官方 Vue JSX 插件编译 TSX 与无 template 的 render SFC', async () => {
  const { transformVueJsx } = await import('../frontend/graphics/symbol-source-package/jsx.mjs')
  const source = pkg({ 'Main.vue': `<script lang="tsx">import {defineComponent} from 'vue'; export default defineComponent({setup(){ const value: number = 7; return () => <strong>{value}</strong> }})</script>` })
  const runtime = await execute(compile(source, { jsxTransform: transformVueJsx }).html)
  assert.match(await runtime.snapshot(), />7<\/strong>/)
})


test('真实 Alert UnoCSS 选择器转义与资源 url() 都原样保留', () => {
  // 这一条来自真实 Element Plus Alert 的 UnoCSS 产物：选择器里的 `\!` 是转义类名，
  // 资源值里的 `u\72l(` 是转义属性名。两者都必须原样透过 —— 早先后者被判成
  // 「未解析的资源引用」，于是带任何 URL 的组件样式都存不进图元库。
  const css = String.raw`.\!w-150px{width:150px !important;}.\!w-180px{width:180px !important;}.\!w-360px{width:360px !important;}`
  const input = (style) => pkg({
    'Main.vue': '<script setup>import "./utilities.css"</script><template><div class="!w-150px">alert</div></template>',
    'utilities.css': style
  })
  const compiled = compile(input(css))
  assert.ok(compiled.html.includes(css))
  // 远程地址、转义属性名、外链 @import：都是作者正常写法，运行时会真的加载。
  for (const style of [
    '.safe{background:url(https://example.org/image.png)}',
    String.raw`.safe{background:u\72l(https://example.org/image.png)}`,
    String.raw`.safe{--image:u\72l(https://example.org/image.png);background:var(--image)}`,
    '@import "./missing.css";'
  ]) {
    assert.ok(compile(input(style)).html.length > 0, style)
  }
  // 转义的 at-rule 名是**真语法错误**（postcss：At-rule without name），不是资源策略：
  // 这种写法浏览器也解析不了，报出来是帮作者定位，不是拦他。
  rejects(() => compile(input(String.raw`@\69mport "https://example.org/theme.css";`)), 'COMPILE', 'utilities.css')
})


test('HTML 超限诊断报告实测字节且不返回截断产物', () => {
  assert.throws(() => compile(minimal(), { vueRuntime: 'x'.repeat(SOURCE_COMPILE_LIMITS.htmlBytes) }), (error) => {
    assert.equal(error.diagnostic.code, 'LIMIT')
    const bytes = error.message.match(/实际 (\d+) 字节/)
    assert.ok(bytes && Number(bytes[1]) > SOURCE_COMPILE_LIMITS.htmlBytes)
    return true
  })
})

// 官方子入口保持模块身份，依赖契约仍只有 echarts 根声明。
test('ECharts 明确子入口共用宿主运行时，未知路径拒绝', () => {
  const paths = ['core', 'components', 'charts', 'features', 'renderers']
  const source = pkg({ 'Main.vue': `<script setup>${paths.map((name, index) => `import * as ns${index} from 'echarts/${name}'; console.log(ns${index});`).join('')}</script><template><div>图表</div></template>` }, 'Main.vue', ['vue', 'echarts'])
  for (const name of paths) assert.deepEqual(resolvePackageImport(source, 'Main.vue', 'echarts/' + name), { kind: 'runtime', id: 'echarts/' + name })
  const result = compile(source)
  assert.deepEqual(result.dependencies, ['vue', 'echarts'])
  assert.match(result.html, /data-symbol-runtime="echarts"/)
  assert.match(result.html, /__symbolEchartsModules/)
  rejects(() => resolvePackageImport({ ...source, dependencies: ['vue'] }, 'Main.vue', 'echarts/core'), 'DEPENDENCY')
  for (const path of ['echarts/lib/core', 'echarts/unknown', 'echarts/core?x', 'echarts/core/../charts']) rejects(() => resolvePackageImport(source, 'Main.vue', path), 'IMPORT')
})
