// 全语料回归：297 条内置图元都必须能导出成**两条编译器都吃下去**的 SFC。
//
// 单测（`symbol-sfc-recipe.test.mjs`）用手写的小图元覆盖规则；这里跑真实语料，
// 因为缺陷几乎都出在"只有真数据才有"的形状上：嵌套的 `Max(0, Min(100, x))`、
// 45 个参数、写成一行几千字符的模板。
//
// 两条编译链缺一不可：
// - `vue/compiler-sfc`（构建期）：能过才算"这是一份合法 SFC"；
// - `compileVueSymbol`（画布 iframe 的真实运行时）：能过才算"这份导出在图元运行
//   环境里也能跑"。它不设白名单（TS / TSX / 任意 npm 包 / 动态 import 都放行），
//   所以这条断言真正验证的是「产物是一份语法正确的自包含文档」。
import assert from 'node:assert/strict'
import test from 'node:test'

import { resolvePackageImport, validateSourcePackage } from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs'
import { compileScript, parse } from 'vue/compiler-sfc'
import { symbolRecipePackage } from '../frontend/graphics/symbol-editor/symbol-sfc-recipe.mjs'
import { ARTIFACT_VUE_RUNTIME } from '../frontend/graphics/symbol-editor/symbol-vue-artifact.testkit.mjs'
import { compileVueSymbol } from '../frontend/graphics/symbol-editor/vue-symbol-compiler.mjs'

// 内置图元插件清单：与 `@scada-widgets/workspace/symbol-plugins.ts` 同一批包。
// 这里逐个相对 import 是因为 `index.mjs` 只在包内存在（另有 `.ts` 的插件没有
// 预编译产物，不在内置语料里）。
//
// 这条相对路径跨了包（`biz/scada-symbols` → `biz/scada-widgets`），只出现在测试里：
// 边界门禁对测试放宽「跨包相对」这一条，但仍要求落在对方 `src/` 内——这里指向
// `frontend/plugins/*/index.mjs`，是插件真正被生产代码加载的同一份文件。
const PLUGIN_DIRS = [
    'gauge-widgets',
    'indicator-widgets',
    'button-widgets',
    'switch-widgets',
    'control-widgets',
    'input-widgets',
    'nav-widgets',
    'chart-widgets',
    'popup-widgets',
    'alarm-widgets',
    'alarm-dashboard',
    'composite-widgets'
]

/** @type {{ id: string, plugin: string }[]} */
const symbols = []
for (const dir of PLUGIN_DIRS) {
    const module = await import(
        `../../../biz/scada/scada-widgets/frontend/plugins/${dir}/index.mjs`
    )
    const plugin = Object.values(module).find((value) => value && Array.isArray(value.symbols))
    assert.ok(plugin, `${dir} 没有导出带 symbols 的插件`)
    for (const symbol of plugin.symbols) symbols.push({ ...symbol, plugin: dir })
}

test('内置语料非空：避免插件清单变了以后这个文件静默变成空跑', () => {
    assert.ok(symbols.length > 200, `期望 200 条以上内置图元，实际 ${symbols.length}`)
})

test('全部内置图元导出后通过源码包存储契约校验', () => {
    const failures = []
    for (const symbol of symbols) {
        try {
            const pkg = symbolRecipePackage(symbol)
            const validated = validateSourcePackage(pkg)
            // 入口自己声明 vue；图表图元还要 echarts。导入检查与落库用的是同一份规则。
            for (const dependency of validated.dependencies) {
                resolvePackageImport(validated, validated.entry, dependency)
            }
        } catch (cause) {
            failures.push(`${symbol.plugin}/${symbol.id}：${cause.message}`)
        }
    }
    assert.deepEqual(failures, [])
})

test('全部内置图元导出后通过 vue/compiler-sfc（构建期）', () => {
    const failures = []
    for (const symbol of symbols) {
        try {
            const pkg = symbolRecipePackage(symbol)
            const entry = pkg.files.find((file) => file.path === pkg.entry)
            const { descriptor, errors } = parse(entry.content, { filename: entry.path })
            if (errors.length) throw new Error(errors[0].message)
            compileScript(descriptor, { id: 'corpus', genDefaultAs: '__c', inlineTemplate: true, isProd: true })
        } catch (cause) {
            failures.push(`${symbol.plugin}/${symbol.id}：${cause.message}`)
        }
    }
    assert.deepEqual(failures, [])
})

test('全部内置图元导出后通过 compileVueSymbol（画布真实运行时）', () => {
    const failures = []
    for (const symbol of symbols) {
        try {
            const pkg = symbolRecipePackage(symbol)
            const entry = pkg.files.find((file) => file.path === pkg.entry)
            compileVueSymbol(entry.content, { vueRuntime: ARTIFACT_VUE_RUNTIME })
        } catch (cause) {
            failures.push(`${symbol.plugin}/${symbol.id}：${cause.message}`)
        }
    }
    assert.deepEqual(failures, [])
})

/**
 * 产物里不能再留画布的表达式白名单函数。
 *
 * 这些函数名只在画布的求值器里有定义。留在产物里的每一个都是浏览器里的
 * `ReferenceError`，整个图元渲染成空白——而"能编译过"掩盖不了它。
 */
test('产物里没有残留的画布表达式函数调用', () => {
    const leftovers = []
    for (const symbol of symbols) {
        const pkg = symbolRecipePackage(symbol)
        const entry = pkg.files.find((file) => file.path === pkg.entry)
        const found = entry.content.match(/\b(?:Abs|Round|Fixed|Int|Min|Max|Len|Upper|Lower|Trim|FormatTime)\s*\(/g)
        if (found) leftovers.push(`${symbol.plugin}/${symbol.id}：${found.slice(0, 3).join(' ')}`)
    }
    assert.deepEqual(leftovers, [])
})

/**
 * 导出的 SFC 不带 `lang="ts"`：导出的目的是「丢进普通 Vue 工程就能 import」，
 * 而普通工程的 SFC 未必配了 TS 编译。这与运行时的能力无关——图元运行时**接受**
 * `lang="ts"`（作者写 TS 直接存即可），只是导出产物不该替使用者做这个选择。
 */
test('导出产物不使用 TypeScript 标记（运行时本身接受 TypeScript）', () => {
    const failures = []
    for (const symbol of symbols) {
        const pkg = symbolRecipePackage(symbol)
        const entry = pkg.files.find((file) => file.path === pkg.entry)
        if (/lang=["']ts["']/.test(entry.content)) failures.push(`${symbol.plugin}/${symbol.id}`)
    }
    assert.deepEqual(failures, [])
})

test('运行时接受 TypeScript 与 TSX：同一份源码在两种 lang 下都能编译', () => {
    // 这两条曾经被明确拒绝（白名单只有 js/javascript/css），现在图元运行时就是
    // 一个小 playground，lang 不该是限制项。断言落在「产物语法正确」上：
    // 类型标注必须被剥掉，否则浏览器直接 SyntaxError。
    const ts = compileVueSymbol(
        `<script setup lang="ts">
import { ref, computed } from 'vue'
const props = defineProps<{ label?: string }>()
const n = ref<number>(1)
const doubled = computed<number>(() => n.value * 2)
</script>
<template><div>{{ props.label }} {{ doubled }}</div></template>
`,
        { vueRuntime: ARTIFACT_VUE_RUNTIME }
    )
    assert.equal(/<\/script>/.test(ts.slice(ts.lastIndexOf('<script type="module">'))), true)
    const moduleCode = ts.slice(ts.lastIndexOf('<script type="module">'))
    assert.equal(/\(__props: any\)/.test(moduleCode), false, '类型标注必须被剥掉')
    assert.equal(/ref<number>/.test(moduleCode), false, '泛型标注必须被剥掉')
    assert.ok(moduleCode.includes('createApp'), '挂载代码必须在产物里')

    const tsx = compileVueSymbol(
        `<script setup lang="tsx">
import { h } from 'vue'
const label = 'tsx'
const view = () => h('span', label)
</script>
<template><div>{{ label }}</div></template>
`,
        { vueRuntime: ARTIFACT_VUE_RUNTIME }
    )
    assert.ok(tsx.includes('symbol-vue-root'))
    assert.equal(/lang="tsx"/.test(tsx), false)
})
