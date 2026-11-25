// 图元运行时编译器：产物必须是「语法正确的自包含文档」，不是「看起来像样的字符串」。
//
// 这里每条断言都对应过一个真实缺陷；最关键的一条是**用 Babel 重新解析产物里的
// module 脚本**——类型标注残留、死代码、importmap 拼错，都只有真解析才能发现。
import { transform } from '@babel/standalone'
import { htmlLiveDocument } from '@studio/common/components/canvas-kernel/frontend/template/html-symbol.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ARTIFACT_VUE_RUNTIME } from '../frontend/graphics/symbol-editor/symbol-vue-artifact.testkit.mjs'
import { compileVueSymbol, rewriteSymbolImports, stripSymbolTypes, vueRuntimeFacadeUrl } from '../frontend/graphics/symbol-editor/vue-symbol-compiler.mjs'

const options = { vueRuntime: ARTIFACT_VUE_RUNTIME }

/** 取出产物里的 `type="module"` 脚本正文。 */
function moduleCodeOf(document) {
    const at = document.lastIndexOf('<script type="module">')
    assert.notEqual(at, -1, '产物里必须有 <script type="module">')
    const rest = document.slice(at + '<script type="module">'.length)
    const end = rest.lastIndexOf('</script>')
    assert.notEqual(end, -1)
    // 内联时的 `<\/script` 转义要还原，否则解析出来是坏代码。
    return rest.slice(0, end).replace(/<\\\/script/g, '</script')
}

/** 只解析、不转换：语法错会抛，这正是要拦的东西。 */
function assertParses(code) {
    transform(code, {
        filename: 'artifact.mjs',
        configFile: false,
        babelrc: false,
        sourceType: 'module',
        parserOpts: { sourceType: 'module' },
        plugins: []
    })
}

/** 取出产物里的 importmap。 */
function importmapOf(document) {
    const match = /<script type="importmap">([\s\S]*?)<\/script>/.exec(document)
    assert.ok(match, '产物里必须有 importmap')
    return JSON.parse(match[1].replace(/<\\\/script/g, '</script'))
}

test('产物是可直接运行的文档：module 脚本能被重新解析，且带内联运行时', () => {
    const document = compileVueSymbol(
        `<script setup>
import { ref } from 'vue'
const n = ref(1)
</script>
<template><div>{{ n }}</div></template>`,
        options
    )
    assertParses(moduleCodeOf(document))
    // 内联运行时：产物自包含，不依赖宿主另外产出的资产路径。
    assert.ok(document.includes('var Vue='), 'Vue 全局构建必须内联进产物')
    assert.ok(document.includes('id="symbol-vue-root"'))
    // 顺序：运行时 → 报错兜底 → importmap → module。importmap 必须在任何 module 之前。
    const positions = [
        document.indexOf('var Vue='),
        document.indexOf('unhandledrejection'),
        document.indexOf('<script type="importmap">'),
        document.indexOf('<script type="module">')
    ]
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b))
})

test('TypeScript 与 TSX 都被剥掉：浏览器里不会出现类型标注', () => {
    const document = compileVueSymbol(
        `<script setup lang="ts">
import { ref, computed } from 'vue'
const props = defineProps<{ label?: string }>()
const n = ref<number>(1)
const doubled = computed<number>(() => n.value * 2)
</script>
<template><div>{{ props.label }} {{ doubled }}</div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    // 曾经的真实缺陷：`compileScript` 会把 `setup(__props: any)` 原样留在产物里。
    assert.equal(/__props\s*:\s*any/.test(code), false)
    assert.equal(/ref<number>/.test(code), false)
    assert.equal(/computed<number>/.test(code), false)
})

test('没有死代码：挂载的就是 __symbol，不存在三目两边相同的假分支', () => {
    const document = compileVueSymbol(
        `<script setup>const n = 1</script><template><div>{{ n }}</div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    assert.ok(code.includes('h(__symbol'))
    assert.equal(/undefined\s*\?\?\s*__symbol/.test(code), false)
})

test('`export default` 由 genDefaultAs 收成 __symbol：不会被当成交给浏览器的默认导出', () => {
    const document = compileVueSymbol(
        `<script>
import { ref } from 'vue'
export default { setup() { return { n: ref(1) } } }
</script>
<template><div>{{ n }}</div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    // module 里不能有 `export default`：那会让 `__symbol` 不再是被挂载的那个对象。
    assert.equal(/export\s+default\b/.test(code), false)
    assert.ok(code.includes('const __symbol ='))
})

test('vue 的静态导入改写成读内联运行时，裸模块名原样留给 importmap', () => {
    const document = compileVueSymbol(
        `<script setup>
import { ref } from 'vue'
import dayjs from 'dayjs'
const t = ref(dayjs().valueOf())
</script>
<template><div>{{ t }}</div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    // vue 不再以模块说明符出现（否则浏览器要去解析一个不存在的 `vue` 包）。
    assert.equal(/from\s+['"]vue['"]/.test(code), false)
    assert.ok(code.includes('globalThis.Vue'))
    const map = importmapOf(document)
    // 第三方包只在 importmap 里出现一次，源码保持作者写的原样。
    assert.ok(map.imports.dayjs.startsWith('https://esm.sh/dayjs'))
    assert.ok(code.includes("from 'dayjs'"))
})

test('动态 import 与 `export … from` 交给 importmap，不生成第二套改写规则', () => {
    const document = compileVueSymbol(
        `<script setup>
import { ref } from 'vue'
import { version } from 'vue'
const lazy = () => import('vue')
const n = ref(version)
</script>
<template><div>{{ n }}</div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    // 动态 import 保持原样：importmap 的 `vue` 指向内联运行时 facade。
    assert.ok(code.includes("import('vue')"))
    const map = importmapOf(document)
    const facade = decodeURIComponent(map.imports.vue.replace('data:text/javascript;charset=utf-8,', ''))
    assert.ok(facade.includes('globalThis.Vue'))
    assert.ok(facade.includes('export const {'))
})

test('importmap 的 vue facade 只导出合法标识符，且覆盖 Vue 的公开 API', () => {
    const url = vueRuntimeFacadeUrl()
    const code = decodeURIComponent(url.replace('data:text/javascript;charset=utf-8,', ''))
    assertParses(code)
    // 曾经的真实缺陷：把 `'vue/': vueUrl + '/'` 也写进 importmap，拼出 `xxx.js/` 这种垃圾 URL。
    assert.equal(code.includes("'vue/'"), false)
    for (const name of ['ref', 'computed', 'createApp', 'h', 'reactive', 'useTemplateRef']) {
        assert.ok(code.includes(name), `facade 必须导出 ${name}`)
    }
    // 保留字不能出现在 `export const { … }` 里。
    assert.equal(/export const \{[^}]*\bdefault\b/.test(code), false)
})

test('echarts 静态导入读宿主注入的模块表，并在根节点上打运行时标记', () => {
    const document = compileVueSymbol(
        `<script setup>
import * as echarts from 'echarts'
</script>
<template><div id="chart"></div></template>`,
        options
    )
    const code = moduleCodeOf(document)
    assertParses(code)
    assert.ok(code.includes('__symbolEchartsModules'))
    // 宿主靠这个标记决定要不要注入 ECharts 包（`vueSymbolRuntimeScripts`）。
    assert.ok(document.includes('data-symbol-runtime="echarts"'))
})

test('样式预处理器与块级 src 给出可执行的报错，而不是静默产出坏代码', () => {
    assert.throws(
        () => compileVueSymbol('<template><div/></template><style lang="scss">a{}</style>', options),
        /样式预处理器 lang="scss"/
    )
    assert.throws(
        () => compileVueSymbol('<template src="./x.html"></template>', options),
        /没有第二个文件/
    )
})

test('缺少运行时源码时明确报错，而不是把 undefined 拼进产物', () => {
    assert.throws(() => compileVueSymbol('<template><div/></template>'), /Vue 运行时源码缺失/)
    assert.throws(
        () => compileVueSymbol('<template><div/></template>', { vueRuntime: 'console.log(1)' }),
        /Vue 运行时源码缺失/
    )
})

test('产物超过 3 MiB 时拒绝（图元库存不下）', () => {
    const padding = '/*' + 'x'.repeat(3 * 1024 * 1024) + '*/'
    assert.throws(
        () => compileVueSymbol(`<script setup>${padding}</script><template><div/></template>`, options),
        /超过 3 MiB/
    )
})

test('导入改写是纯函数：注释、字符串与模板字面量里的 import 不被误伤', () => {
    const code = [
        "// import x from 'vue'",
        "const text = \"import y from 'vue'\"",
        'const tpl = `import z from \'vue\'`',
        "import { ref } from 'vue'"
    ].join('\n')
    const result = rewriteSymbolImports(code)
    assert.ok(result.code.includes("// import x from 'vue'"))
    assert.ok(result.code.includes('const text = "import y from \'vue\'"'))
    assert.ok(result.code.includes("import { ref } from 'vue'") === false)
    assert.deepEqual(result.bareSpecifiers, [])
})

test('类型剥离对纯 JS 是恒等变换（不引入 Babel 开销与格式抖动）', () => {
    const code = 'const a = 1\n'
    assert.equal(stripSymbolTypes(code, { ts: false, jsx: false }), code)
})

test('没有 template 只有 script 也能跑：组件自己 render', () => {
    const document = compileVueSymbol(
        `<script>
import { h } from 'vue'
export default { render: () => h('div', 'only script') }
</script>`,
        options
    )
    assertParses(moduleCodeOf(document))
    assert.ok(document.includes('id="symbol-vue-root"'))
})

test('既没有 template 也没有 script 时明确报错', () => {
    assert.throws(() => compileVueSymbol('<style>a{}</style>', options), /需要 <template> 或 <script>/)
})

test('产物能被实时文档二次包装而不失效（预览 / 组件库走的就是这条路）', () => {
    // `HtmlSymbolStage` 与 `SymbolPreview` 把编译产物当成一份 HTML 交给
    // `htmlLiveDocument`。这条路径曾经把 importmap 与内联运行时一起冲掉
    // （「二次清洗把包装拆掉」），症状是组件库里每个 Vue 图元都是一格空白。
    const artifact = compileVueSymbol(
        `<script setup lang="ts">
import { ref } from 'vue'
const n = ref<number>(3)
</script>
<template><div class="v">{{ n }}</div></template>
<style scoped>.v{color:red}</style>`,
        options
    )
    const { document } = htmlLiveDocument({ html: artifact, width: 128, height: 128 })
    // 内联运行时、importmap、module 三者都还在，且顺序不变。
    const positions = [
        document.indexOf('var Vue='),
        document.indexOf('<script type="importmap">'),
        document.indexOf('<script type="module">')
    ]
    assert.ok(positions.every((at) => at !== -1), '运行时 / importmap / module 都必须保留')
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b))
    // scoped 样式还在（样式的收敛不改选择器语义）。
    assert.ok(document.includes('.v{color:red}') || document.includes('[data-v-symbol]'))
    // 类型标注在这条路径上同样不能复活。
    assert.equal(/ref<number>/.test(document), false)
})
