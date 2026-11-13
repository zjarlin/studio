import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import ts from 'typescript'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compileSourcePackage, validateSourcePackage, resolvePackageImport, SourcePackageError } from './index.mjs'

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
  const facade = { ...Vue, createApp: (root) => {
    render = root.render
    return { config: {}, mount: (target) => assert.equal(target, '#symbol-vue-root') }
  } }
  const context = vm.createContext({
    __vue: facade, window: {},
    scada: { ready: () => { ready = true }, onMessage: (handler) => { update = handler } }
  })
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1]
  new vm.Script(script).runInContext(context, { timeout: 2000 })
  assert.equal(ready, true)
  const snapshot = () => renderToString(Vue.createSSRApp({ render }))
  return { snapshot, update }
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

test('非法导入、循环、动态执行与编译错误有文件诊断', () => {
  const withModule = (code) => pkg({
    'Main.vue': `<script setup>import './logic.ts'</script><template><span>ok</span></template>`,
    'logic.ts': code
  })
  for (const code of [`import('vue')`, `import type X = require('vue')`, `import x from 'https://example.com/x.js'`, `export * from 'axios'`]) {
    rejects(() => compile(withModule(code)), 'IMPORT', 'logic.ts')
  }
  for (const code of [`eval('1')`, `new Function('return 1')`, `require('vue')`]) {
    rejects(() => compile(withModule(code)), 'EXECUTION', 'logic.ts')
  }
  rejects(() => compile(withModule(`await Promise.resolve()`)), 'MODULE', 'logic.ts')
  rejects(() => compile(withModule(`import './logic.ts'`)), 'CYCLE', 'logic.ts')
  rejects(() => compile(withModule(`import * as echarts from 'echarts'`)), 'DEPENDENCY', 'logic.ts')
  rejects(() => compile(withModule('const x: number = ;')), 'SYNTAX', 'logic.ts')
  rejects(() => compile(pkg({ 'Main.vue': '<script setup>import \'./bad.css\'</script><template><div /></template>', 'bad.css': 'p{' })), 'COMPILE', 'bad.css')
  rejects(() => compile(pkg({ 'Main.vue': '<template><div></template>' })), 'COMPILE', 'Main.vue')
  rejects(() => compile(pkg({ 'Main.vue': '<template><div /></template><style>@import "https://example.com/x";</style>' })), 'CSS', 'Main.vue')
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
