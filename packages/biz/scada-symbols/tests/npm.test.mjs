import test from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
import { SOURCE_COMPILE_LIMITS } from '../frontend/graphics/symbol-source-package/limits.mjs'
import { runInNewContext } from 'node:vm'
import { normalizeNpmGlobals } from '../frontend/graphics/symbol-source-package/npm-integrity.mjs'
import { compileSourcePackageWithNpm, resolveNpmDependencies, validateSourcePackage, createNpmResolver, verifyCompiledNpmIntegrity } from '../frontend/graphics/symbol-source-package/index.mjs'

const source = (specifier = 'example') => ({ version: 1, entry: 'Main.vue', dependencies: ['vue'], npmDependencies: { example: '1.2.3' }, files: [{ path: 'Main.vue', content: `<script setup>import value from '${specifier}'</script><template>{{value}}</template>` }] })
const options = { typescript: ts, vueRuntime: 'const Vue = {};' }

test('精确版本声明保留并拒绝范围、URL、宿主 Vue 副本', () => {
  assert.deepEqual(validateSourcePackage(source()).npmDependencies, { example: '1.2.3' })
  for (const npmDependencies of [{ example: '^1.2.3' }, { example: 'latest' }, { vue: '3.5.45' }, { '@vue/runtime-core': '3.5.45' }, { '../escape': '1.2.3' }, null]) {
    assert.throws(() => validateSourcePackage({ ...source(), npmDependencies }), /npm/)
  }
})

test('移除构建期 HMR 守卫，生成可解析的 classic script 并拒绝其它 import.meta', async () => {
  const input = {
    ...source(),
    npmDependencies: {},
    files: [
      { path: 'Main.vue', content: `<script setup lang="ts">import { label } from './config'</script><template>{{ label }}</template>` },
      { path: 'config.ts', content: `export const label = 'hmr-safe'\nconst dispose = () => {}\nif (import.meta.hot) {\n  import.meta.hot.dispose(dispose)\n}` }
    ]
  }
  const compiled = await compileSourcePackageWithNpm(input, { ...options, npmResolver: async () => { throw new Error('不应下载依赖') } })
  const script = compiled.html.match(/<script>([\s\S]*)<\/script>/)?.[1]
  assert.ok(script)
  assert.doesNotMatch(script, /import\.meta/)
  assert.doesNotThrow(() => new Function(script))
  await verifyCompiledNpmIntegrity(compiled.html)

  const unsupported = {
    ...input,
    files: input.files.map((file) => file.path === 'config.ts' ? { ...file, content: 'export const label = import.meta.url' } : file)
  }
  await assert.rejects(compileSourcePackageWithNpm(unsupported, options), /编译模型不支持 import\.meta/)
})

test('传递模块、CSS、Vue 单例静态内联并记录每个下载的 SHA256', async () => {
  const requests = []
  const npmResolver = async (url) => {
    requests.push(url)
    if (url.includes('?bundle')) return { code: 'export {default} from "/example@1.2.3/es2020/example.mjs"' }
    if (url.endsWith('/example.mjs')) return { code: 'import {ref} from "vue"; import "./theme.css"; import {value} from "./value.mjs"; export default ref(value)' }
    if (url.endsWith('/theme.css')) return { code: '.example{color:rgb(1,2,3)}' }
    return { code: 'export const value = 3' }
  }
  const compiled = await compileSourcePackageWithNpm(source(), { ...options, npmResolver })
  assert.equal(requests.length, 4)
  assert.equal(new URL(requests[0]).searchParams.get('external').split(',').slice(0, 2).join(','), 'vue,echarts')
  assert.equal(compiled.npmLock.length, 4)
  assert.ok(compiled.npmLock.every((entry) => /^[a-f0-9]{64}$/.test(entry.sha256)))
  assert.match(compiled.html, /\.example\{color:rgb\(1,2,3\)\}/)
  assert.match(compiled.html, /if \(id === 'vue'\) return Vue/)
})

test('未声明依赖、网络错误与离线内联边界都有诊断', async () => {
  await assert.rejects(resolveNpmDependencies(source('undeclared')), /不支持的导入 undeclared/)
  await assert.rejects(resolveNpmDependencies(source(), { npmResolver: async () => { throw new Error('offline') } }), /Main.vue.*offline/)
  // 这几条是「离线内联」这个模型做不到的事，与安全策略无关：`node:` 内置模块没有
  // 可内联的实现，变量说明符的动态 import 无法在编译期锁定依赖图，`process.*`
  // 在浏览器里根本不存在（放过去只会得到一行运行时 `ReferenceError`）。
  for (const code of ['import fs from "node:fs"', 'export default import(chunkPath)', 'export default process.cwd()']) {
    await assert.rejects(compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code }) }))
  }
  // `new Function` 不再被拦：运行时文档本来就允许任意代码，原样内联即可。
  const inline = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code: 'export default new Function("return 1")' }) })
  assert.match(inline.html, /new Function/)
  // 依赖 CSS 里的远程 url() 也原样保留（运行时会真的加载）。
  const withCss = { ...source(), files: [{ path: 'Main.vue', content: `<script setup>import 'example/theme.css'; import value from 'example'</script><template>{{ value }}</template>` }] }
  const css = await compileSourcePackageWithNpm(withCss, {
    ...options,
    // CSS 请求的 URL 带一串查询串，所以按 pathname 判类型。
    npmResolver: async (url) => ({ code: new URL(url).pathname.endsWith('.css') ? 'a{background:url(https://example.org/a.png)}' : 'export default 3' })
  })
  assert.match(css.html, /url\(https:\/\/example\.org\/a\.png\)/)
  await assert.rejects(resolveNpmDependencies(source(), { npmResolver: async () => ({ code: 'x'.repeat(SOURCE_COMPILE_LIMITS.npmBytes + 1) }) }), /3 MiB/)
})

test('下载器拒绝 HTTP 错误、跨域响应与响应超限', async () => {
  await assert.rejects(createNpmResolver({ fetch: async () => new Response('missing', { status: 404 }) })('https://esm.sh/example@1.2.3'), /HTTP 404/)
  await assert.rejects(createNpmResolver({ fetch: async () => new Response('x'.repeat(SOURCE_COMPILE_LIMITS.npmBytes + 1)) })('https://esm.sh/example@1.2.3'), /3 MiB/)
  await assert.rejects(createNpmResolver()('https://other.example/x'), /不属于/)
  const boundary = await createNpmResolver({ fetch: async () => new Response('x'.repeat(SOURCE_COMPILE_LIMITS.npmBytes)) })('https://esm.sh/example@1.2.3')
  assert.equal(boundary.code.length, SOURCE_COMPILE_LIMITS.npmBytes)
})


test('只规范化 npm 常量全局探测并验证真正嵌入的工厂哈希', async () => {
  const compiled = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code: 'export default Function("return this")()' }) })
  const [entry] = compiled.npmLock
  assert.equal(entry.transforms.length, 1)
  assert.equal(entry.transforms[0].original, 'Function("return this")()')
  assert.notEqual(entry.originalSha256, entry.sha256)
  assert.deepEqual(await verifyCompiledNpmIntegrity(compiled.html), compiled.npmLock)
  const escaped = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code: `export default '</script>'` }) })
  await verifyCompiledNpmIntegrity(escaped.html)
  await assert.rejects(verifyCompiledNpmIntegrity(compiled.html.replace('exports.default = globalThis', 'exports.default = null')), /哈希不一致/)
  await assert.rejects(verifyCompiledNpmIntegrity(compiled.html.replace(entry.embeddedSha256, '0'.repeat(64))), /哈希不一致/)
  // 这几种都不是「常量全局探测」的形状，所以不会被规范化改写；它们仍然原样内联
  // （`new Function` 是作者的自由）。早期版本把它们当错误拒掉，理由是"动态执行"，
  // 那是安全策略而不是编译能力 —— 运行时文档本来就允许任意代码。
  for (const code of ['export default Function("return document")()', 'export default Function("return this")', 'export default Function("x", "return x")()', 'const globalThis = {}; export default Function("return this")()']) {
    const result = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code }) })
    assert.equal(result.npmLock[0].transforms.length, 0, code)
    await verifyCompiledNpmIntegrity(result.html)
  }
})

test('锁校验检测 CSS 篡改和丢失的依赖条目', async () => {
  const compiled = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async (url) => ({ code: url.endsWith('.css') ? '.npm-style{color:red}' : 'import "./style.css"; export default 1' }) })
  await verifyCompiledNpmIntegrity(compiled.html)
  await assert.rejects(verifyCompiledNpmIntegrity(compiled.html.replace('color:red', 'color:blue')), /CSS.*哈希不一致/)
  await assert.rejects(verifyCompiledNpmIntegrity(compiled.html.replace(JSON.stringify(compiled.npmLock), '[]')), /数量不一致/)
})


test('mts 与声明文件保留，类型导入擦除且不触发 npm 下载', async () => {
  const input = { ...source(), files: [
    { path: 'Main.vue', content: `<script setup lang="ts">import type {Value} from './model.d.mts'; import {value} from './value.mts'; const typed: Value = value</script><template>{{typed}}</template>` },
    { path: 'model.d.mts', content: `export type Value = number; export type Other = import('unavailable-type-package').Other` },
    { path: 'value.mts', content: 'export const value = 42' }
  ] }
  const result = await compileSourcePackageWithNpm(input, { ...options, npmResolver: async () => { throw new Error('不应下载') } })
  assert.equal(result.npmLock.length, 0)
  assert.ok(result.files.includes('value.mts'))
  assert.ok(!result.files.includes('model.d.mts'))
})

test('Vue 宏从源码包内的 d.mts 读取 Props，不接宿主文件系统', async () => {
  const input = { ...source(), files: [
    { path: 'Main.vue', content: `<script setup lang="ts">import type {Props} from './model.d.mts'; defineProps<Props>()</script><template>{{label}}</template>` },
    { path: 'model.d.mts', content: 'export interface Props {label: string}' }
  ] }
  const result = await compileSourcePackageWithNpm(input, options)
  assert.match(result.html, /label:/)
  assert.equal(result.npmLock.length, 0)
})

test('隐式仅类型导入先经 TS 擦除，不发送不存在的 npm 导出', async () => {
  const input = { ...source(), files: [{ path: 'Main.vue', content: `<script setup lang="ts">import {Column,Box} from 'example'; const columns: Column[] = []</script><template><Box :columns="columns"/></template>` }] }
  const urls = []
  await compileSourcePackageWithNpm(input, { ...options, npmResolver: async (url) => { urls.push(url); return { code: 'export const Box = {}' } } })
  assert.ok(urls[0].includes('exports=Box'))
  assert.ok(!urls[0].includes('Column'))
})

test('npm CSS 相对 import 在编译期闭合，data 图片保留且可核验', async () => {
  const result = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async (url) => ({ code: url.endsWith('/base.css') ? '.base{color:red}' : url.endsWith('/theme.css') ? '@import "./base.css";.theme{background:url("data:image/svg+xml;utf8,%3Csvg/%3E")}' : 'import "./theme.css"; export default 1' }) })
  assert.ok(!result.html.includes('@import'))
  assert.match(result.html, /data:image\/svg\+xml/)
  assert.ok(result.html.indexOf('.base{') < result.html.indexOf('.theme{'))
  await verifyCompiledNpmIntegrity(result.html)
})

test('按实际入口收集闭包，独立预览不下载其它组件依赖且锁匹配工厂', async () => {
  const input = { ...source(), files: [...source().files,
    { path: 'Child.vue', content: '<template><span>independent</span></template>' },
    { path: 'Unused.vue', content: `<script setup>import missing from 'not-declared'</script><template>{{missing}}</template>` }
  ] }
  const child = await compileSourcePackageWithNpm(input, { ...options, previewEntry: 'Child.vue', npmResolver: async () => { throw new Error('独立预览不应联网') } })
  assert.deepEqual(await verifyCompiledNpmIntegrity(child.html), [])
  const main = await compileSourcePackageWithNpm(input, { ...options, npmResolver: async () => ({ code: 'export default 42' }) })
  assert.equal((await verifyCompiledNpmIntegrity(main.html)).length, 1)
})


test('Vue 官方生产 define 只转换 npm 自由引用，保留 Options API 与原始转换证据', async () => {
  const flags = '[__VUE_OPTIONS_API__, __VUE_PROD_DEVTOOLS__, __VUE_PROD_HYDRATION_MISMATCH_DETAILS__]'
  const normalized = normalizeNpmGlobals(flags)
  assert.equal(JSON.stringify(runInNewContext(normalized.code)), '[true,false,false]')
  assert.equal(normalized.transforms.length, 3)
  assert.match(normalizeNpmGlobals('globalThis.marker = true; const value = Function("return this")()').code, /const value = globalThis/)
  assert.equal(normalizeNpmGlobals('const {flag = __VUE_PROD_DEVTOOLS__} = {}; flag').code, 'const {flag = false} = {}; flag')
  for (const code of [
    'const __VUE_PROD_DEVTOOLS__ = true; __VUE_PROD_DEVTOOLS__',
    'function local(__VUE_PROD_DEVTOOLS__) { return __VUE_PROD_DEVTOOLS__ }',
    'const text = "__VUE_PROD_DEVTOOLS__"; const value = obj.__VUE_PROD_DEVTOOLS__',
    'const obj = { __VUE_PROD_DEVTOOLS__: true }'
  ]) assert.equal(normalizeNpmGlobals(code).code, code)
  assert.equal(JSON.stringify(runInNewContext('(' + normalizeNpmGlobals('({__VUE_PROD_DEVTOOLS__})').code + ')')), '{"__VUE_PROD_DEVTOOLS__":false}')
  const compiled = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async () => ({ code: `export default ${flags}` }) })
  assert.equal(compiled.npmLock[0].transforms.filter((item) => item.kind === 'vue-production-define').length, 3)
  await verifyCompiledNpmIntegrity(compiled.html)
  const author = { ...source(), files: [{path: 'Main.vue', content: '<script setup>const flag = __VUE_PROD_DEVTOOLS__</script><template>{{flag}}</template>'}] }
  const untouched = await compileSourcePackageWithNpm(author, options)
  assert.match(untouched.html, /const flag = __VUE_PROD_DEVTOOLS__/)
})


test('官方 AST compact 保留 license、字符串、正则、ASI 与标识符，不执行源码', async () => {
  const { compactModule } = await import('../frontend/graphics/symbol-source-package/compact.mjs')
  const code = [
    '/*! @license Preserve this notice */',
    '"use strict";',
    'const namedValue = "a b </script>";',
    'const pattern = /a b/;',
    'function automaticSemicolon() { return',
    '  { impossible: true }',
    '}',
    'globalThis.probe = [namedValue, pattern.test(namedValue), automaticSemicolon(), `hello ${namedValue}`];'
  ].join('\n')
  const compact = compactModule(code, 'semantic-fixture.js')
  assert.ok(compact.length < code.length)
  assert.match(compact, /@license Preserve this notice/)
  assert.match(compact, /namedValue/)
  const originalContext = {}
  const compactContext = {}
  runInNewContext(code, originalContext)
  runInNewContext(compact, compactContext)
  assert.equal(JSON.stringify(compactContext.probe), JSON.stringify(originalContext.probe))
  assert.throws(() => compactModule('const invalid = ;', 'invalid.js'))
})

test('仅超预算产物懒加载 compact，保留源码与锁并实际运行；仍超限时拒绝', async () => {
  const plain = source()
  const originalSource = JSON.stringify(plain)
  const small = await compileSourcePackageWithNpm(plain, { ...options, npmResolver: async () => ({ code: 'export default 42' }) })
  assert.equal(small.compacted, false)
  const moduleCode = '/*! @license Complete notice */ export default (() => { let value = 0;' + 'if(value>=0){value++;}'.repeat(10000) + 'return value; })()'
  const compiled = await compileSourcePackageWithNpm(plain, {
    ...options,
    vueRuntime: '/*' + 'padding'.repeat(Math.ceil((SOURCE_COMPILE_LIMITS.htmlBytes - 297000) / 7)) + '*/ const Vue = globalThis.__vue;',
    npmResolver: async () => ({ code: moduleCode })
  })
  assert.equal(compiled.compacted, true)
  assert.equal(JSON.stringify(plain), originalSource)
  assert.ok(new TextEncoder().encode(compiled.html).length <= SOURCE_COMPILE_LIMITS.htmlBytes)
  assert.match(compiled.html, /@license Complete notice/)
  assert.equal(compiled.npmLock[0].emission, 'babel-compact-commonjs')
  await verifyCompiledNpmIntegrity(compiled.html)
  const { default: vm } = await import('node:vm')
  const Vue = await import('vue')
  const { renderToString } = await import('vue/server-renderer')
  let render
  const facade = { ...Vue, createApp: (root) => { render = root.render; return { config: {}, mount() {} } } }
  vm.runInNewContext(compiled.html.match(/<script>([\s\S]*)<\/script>/)[1], { __vue: facade, window: {}, scada: { onMessage() {}, ready() {} } }, { timeout: 3000 })
  assert.match(await renderToString(Vue.createSSRApp({ render })), /10000/)
  await assert.rejects(verifyCompiledNpmIntegrity(compiled.html.replace('value++', 'value--')), /哈希不一致/)
  await assert.rejects(compileSourcePackageWithNpm(plain, { ...options, vueRuntime: '/*' + 'x'.repeat(SOURCE_COMPILE_LIMITS.htmlBytes) + '*/', npmResolver: async () => ({ code: 'export default 42' }) }), /实际 \d+ 字节/)
})


test('传递 peer 根入口完整 bundle，保留副作用与namespace且不重写具体chunk', async () => {
  const requests = []
  const compiled = await compileSourcePackageWithNpm(source(), { ...options, npmResolver: async (url) => {
    requests.push(url)
    if (url.includes('/peer@')) {
      const parsed = new URL(url)
      assert.ok(parsed.searchParams.has('bundle'))
      assert.equal(parsed.searchParams.has('exports'), false)
      assert.ok(parsed.searchParams.get('external').split(',').includes('vue'))
      return { code: 'globalThis.peerEffect = true; export const value = 42; export const retained = 99' }
    }
    if (url.endsWith('/child.mjs')) return { code: 'export const child = 1' }
    return { code: 'import "/peer@>=1.0.0?external=vue&target=es2020"; import * as peer from "/peer@>=1.0.0?external=vue&target=es2020"; import {child} from "./child.mjs"; export default peer.value + child' }
  } })
  assert.equal(requests.filter((url) => url.includes('/peer@')).length, 1)
  assert.ok(requests.some((url) => url.endsWith('/child.mjs')))
  assert.match(compiled.html, /peerEffect = true/)
  assert.match(compiled.html, /retained = 99/)
  await verifyCompiledNpmIntegrity(compiled.html)
  await assert.rejects(compileSourcePackageWithNpm(source(), { ...options, npmResolver: async (url) => {
    if (url.includes('/peer@')) throw new Error('missing complete peer')
    return { code: 'import * as peer from "/peer@1.0.0"; export default peer.value' }
  } }), /missing complete peer/)
})


test('显式精确依赖统一覆盖普通入口、子路径及传递peer，具体chunk不改写并保留来源哈希', async () => {
  const requests = []
  const input = { ...source('example/sub'), npmDependencies: { peer: '2.1.0', example: '1.2.3', '@scope/icons': '3.4.5' } }
  const graph = await resolveNpmDependencies(input, { typescript: ts, npmResolver: async (url) => {
    requests.push(url)
    if (url.endsWith('/fixed.mjs')) return { code: 'export const value = 42', url }
    assert.equal(new URL(url).searchParams.get('deps'), '@scope/icons@3.4.5,example@1.2.3,peer@2.1.0')
    if (decodeURIComponent(new URL(url).pathname) === '/peer@>=1') return { code: 'export {value} from "./fixed.mjs"', url }
    return { code: 'import {value} from "/peer@>=1?external=vue"; export default value', url }
  } })
  assert.equal(new URL(requests[0]).pathname, '/example@1.2.3/sub')
  assert.equal(requests.length, 3)
  assert.ok(graph.lock.every(entry => entry.requestedUrl === entry.url && /^[a-f0-9]{64}$/.test(entry.originalSha256)))
  assert.ok(requests.at(-1).endsWith('/fixed.mjs'))
  const ordinary = []
  await resolveNpmDependencies(source(), { typescript: ts, npmResolver: async url => { ordinary.push(url); return { code: 'export default 1' } } })
  assert.equal(new URL(ordinary[0]).searchParams.get('deps'), 'example@1.2.3')
  assert.ok(!new URL(ordinary[0]).searchParams.get('deps').includes('vue@'))
})


test('已声明peer根ESM规范化为完整精确bundle，嵌套子路径不改写', async () => {
  const requested=[]
  const input={...source(),npmDependencies:{example:'1.2.3',peer:'2.1.0'}}
  await resolveNpmDependencies(input,{typescript:ts,npmResolver:async url=>{
    requested.push(url)
    const path=new URL(url).pathname
    if(path==='/peer@2.1.0')return {code:'export const value=1; export const retained=2'}
    if(path.endsWith('/sub/peer.mjs'))return {code:'export const nested=3'}
    return {code:'import {value} from "/peer@2.1.0/X-test/es2020/peer.mjs"; import {nested} from "/peer@2.1.0/X-test/es2020/sub/peer.mjs"; export default value+nested'}
  }})
  assert.equal(requested.length,3)
  assert.equal(new URL(requested[1]).pathname,'/peer@2.1.0')
  assert.ok(new URL(requested[1]).searchParams.has('bundle'))
  assert.equal(new URL(requested[1]).searchParams.get('exports'),null)
  assert.ok(requested[2].endsWith('/sub/peer.mjs'))
})

test('npm传递ECharts子路径复用宿主runtime id且不下载第二份运行时', async () => {
  const input={...source(),dependencies:['vue','echarts']}
  const graph=await resolveNpmDependencies(input,{typescript:ts,npmResolver:async()=>({code:'import {init} from "echarts/core"; import {BarChart} from "echarts/charts"; export default init'})})
  assert.equal(graph.modules[0].links['echarts/core'],'echarts/core')
  assert.equal(graph.modules[0].links['echarts/charts'],'echarts/charts')
  await assert.rejects(resolveNpmDependencies(source(),{typescript:ts,npmResolver:async()=>({code:'import {init} from "echarts/core";export default init'})}),/必须在宿主依赖中显式声明/)
})
