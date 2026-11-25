// 组件库数据层：纯函数可达，不需要 Vue 运行时。
// 被测的四件事都是「页面上看到的清单从哪来」，所以断言写成"给定输入应该出现哪些条目"，
// 不反过来校验中间数据结构。
import assert from 'node:assert/strict'
import test from 'node:test'

import { resolveSymbolParts } from '@studio/common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import {
    ORIGIN_LABELS,
    RECIPE_LABELS,
    catalogFromAssets,
    catalogFromPlugins,
    categoriesOf,
    filterEntries,
    parameterCountOf,
    recipeKindOf,
    recipeOf
} from '../frontend/graphics/symbol-catalog/use-symbol-catalog.ts'

const framePart = { id: 'frame', d: 'M0 0H64V48H0Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }

/** 三条内置图元：一条静态、一条模板、一条组件，覆盖三种配方标签。 */
const plugins = [
    {
        id: 'demo-widgets',
        symbols: [
            { id: 'demo-static', name: '静态框', category: '演示', width: 64, height: 48, parts: [framePart], ports: [] },
            {
                id: 'demo-template',
                name: '模板灯',
                category: '演示',
                width: 64,
                height: 48,
                parts: [framePart],
                ports: [],
                template: {
                    source: '<circle r="8" :fill="lit ? accent : \'none\'"/>',
                    parameters: [
                        { name: 'lit', type: 'boolean', value: true },
                        { name: 'accent', type: 'string', value: '#18a058' }
                    ]
                }
            },
            {
                id: 'demo-component',
                name: '组件显示',
                category: '面板',
                width: 160,
                height: 72,
                parts: [framePart],
                ports: [],
                component: { key: 'process-value-display' }
            }
        ]
    },
    // 第二条插件与第一条分类不同，用来验分类树与排序。
    { id: 'other-widgets', symbols: [{ id: 'other-static', name: '另一个', category: '仪表', width: 32, height: 32, parts: [framePart], ports: [] }] }
]

test('插件图元用 id 补成 code，并按分类/名称排序', () => {
    const entries = catalogFromPlugins(plugins)
    assert.deepEqual(
        entries.map((entry) => entry.code),
        // `zh-Hans-CN` 排序按拼音：面板(miàn) < 演示(yǎn) < 仪表(yí)。
        // 这正是中文用户翻分类时的预期顺序，不是 Unicode 码位序。
        ['demo-component', 'demo-static', 'demo-template', 'other-static']
    )
    assert.equal(entries[0].origin, 'builtin')
    assert.equal(entries[0].plugin, 'demo-widgets')
    assert.equal(entries[3].plugin, 'other-widgets')
})

test('插件标识重复时跳过重复条目，不让整页失败', () => {
    const entries = catalogFromPlugins([
        { id: 'a', symbols: [{ id: 'dup', name: '甲', category: '演示', width: 16, height: 16, parts: [framePart] }] },
        { id: 'b', symbols: [{ id: 'dup', name: '乙', category: '演示', width: 16, height: 16, parts: [framePart] }] }
    ])
    assert.equal(entries.length, 1)
    // 先注册的胜出：与画布注册表的行为一致。
    assert.equal(entries[0].name, '甲')
})

test('配方识别顺序与落库优先级一致：组件 > 图表 > 源码 > 模板 > 静态', () => {
    assert.equal(recipeKindOf({ component: { key: 'x' }, chart: { kind: 'LINE' } }), 'component')
    assert.equal(recipeKindOf({ chart: { kind: 'LINE' }, template: { source: '<rect/>' } }), 'chart')
    assert.equal(recipeKindOf({ html: { source: '<div/>' }, template: { source: '<rect/>' } }), 'html')
    assert.equal(recipeKindOf({ template: { source: '<rect/>' } }), 'template')
    assert.equal(recipeKindOf({ parts: [framePart] }), 'static')
    // 有 vueSource 但没有 source 也算源码图元。
    assert.equal(recipeKindOf({ html: { vueSource: '<template><div/></template>' } }), 'html')
})

test('参数个数按配方读对字段：模板与 HTML 各在各自下面', () => {
    assert.equal(parameterCountOf({ template: { parameters: [{ name: 'a' }, { name: 'b' }] } }), 2)
    assert.equal(parameterCountOf({ html: { parameters: [{ name: 'a' }] } }), 1)
    assert.equal(parameterCountOf({ parts: [] }), 0)
    // 两个都存在时模块模板优先（与 recipeKindOf 的判定顺序一致）。
    assert.equal(
        parameterCountOf({
            template: { parameters: [{ name: 'a' }] },
            html: { parameters: [{ name: 'a' }, { name: 'b' }] }
        }),
        1
    )
})

test('每条条目都有可读的配方与来源标签', () => {
    const entries = catalogFromPlugins(plugins)
    for (const entry of entries) {
        assert.ok(RECIPE_LABELS[entry.recipe], `${entry.code} 缺少配方标签`)
        assert.ok(ORIGIN_LABELS[entry.origin], `${entry.code} 缺少来源标签`)
    }
})

test('分类树带计数，按分类名排序', () => {
    // 分类树与列表用同一套拼音顺序，左侧导航与右侧卡片不会互相错位。
    assert.deepEqual(categoriesOf(catalogFromPlugins(plugins)), [
        { category: '面板', count: 1 },
        { category: '演示', count: 2 },
        { category: '仪表', count: 1 }
    ])
})

test('四个筛选维度可以叠加', () => {
    const entries = catalogFromPlugins(plugins)
    const base = { keyword: '', category: '', origin: '', recipe: '' }
    assert.equal(filterEntries(entries, { ...base }).length, 4)
    assert.equal(filterEntries(entries, { ...base, category: '演示' }).length, 2)
    assert.equal(filterEntries(entries, { ...base, recipe: 'template' }).length, 1)
    assert.equal(filterEntries(entries, { ...base, origin: 'tenant' }).length, 0)
    // 关键词匹配标识、名称、分类三处。
    assert.equal(filterEntries(entries, { ...base, keyword: 'DEmo-temp' }).length, 1)
    assert.equal(filterEntries(entries, { ...base, keyword: '仪表' }).length, 1)
    // 叠加后无交集时返回空，而不是退化成"忽略某个条件"。
    assert.equal(filterEntries(entries, { ...base, category: '演示', recipe: 'component' }).length, 0)
})

/**
 * 预览只有一份实现：组件库把条目交给 `SymbolPreview`（→ `resolveSymbolParts`），
 * 与画布、图库缩略图走同一条求值路径。
 *
 * 这条断言就是那个约定的快门：条目里带的定义必须能被 `resolveSymbolParts` 直接吃下去，
 * 且模板图元按自带参数求值成功、静态图元原样返回 parts、坏模板退回静态几何。
 */
test('条目定义能被画布的求值入口直接消费', () => {
    const entries = catalogFromPlugins(plugins)
    const template = entries.find((entry) => entry.code === 'demo-template')
    // 模板图元：求值成功，且不退回静态几何（失败时 failed 为 true）。
    const evaluated = resolveSymbolParts(template.definition, {})
    assert.equal(evaluated.failed, false)
    assert.ok(evaluated.parts.length >= 1)

    // 静态图元：没有配方，parts 原样返回。
    const staticEntry = entries.find((entry) => entry.code === 'demo-static')
    assert.deepEqual(resolveSymbolParts(staticEntry.definition, {}).parts, staticEntry.definition.parts)

    // 坏模板：必须退回静态 parts 并标记 failed，而不是抛到页面上。
    const broken = catalogFromPlugins([
        {
            id: 'p',
            symbols: [
                {
                    id: 'bad',
                    name: '坏',
                    category: '演示',
                    width: 16,
                    height: 16,
                    parts: [framePart],
                    template: { source: '<rect ', parameters: [] }
                }
            ]
        }
    ])[0]
    const fallback = resolveSymbolParts(broken.definition, {})
    assert.equal(fallback.failed, true)
    assert.deepEqual(fallback.parts, broken.definition.parts)
})

test('条目能导出最小可用源码，坏定义明确报错而不是静默空串', () => {
    const entries = catalogFromPlugins(plugins)
    for (const entry of entries) {
        const recipe = recipeOf(entry)
        assert.ok(recipe.ok, `${entry.code} 导出失败：${recipe.error}`)
        assert.match(recipe.source, /<template>/)
    }
    // 插件数据尺寸坏了（0×0）：内置图元的形状会被兜底修复成 128×128，
    // 组件库因此还能预览与导出，而不是让一条脏数据在列表里变成一个 0×0 的空白格。
    const repaired = catalogFromPlugins([
        { id: 'p', symbols: [{ id: 'zero', name: '零尺寸', category: '演示', width: 0, height: 0, parts: [framePart] }] }
    ])[0]
    assert.equal(repaired.width, 128)
    assert.ok(recipeOf(repaired).ok)

    // 真正不可导出的定义（没有任何几何）必须报可读错误，不能返回空串冒充成功。
    const geometryless = catalogFromPlugins([
        { id: 'p', symbols: [{ id: 'empty', name: '空', category: '演示', width: 64, height: 48, parts: [] }] }
    ])[0]
    const recipe = recipeOf(geometryless)
    assert.equal(recipe.ok, false)
    assert.match(recipe.error, /没有可导出的几何/)
})

test('组件图元的导出是静态兜底，不含动态 import', () => {
    const entries = catalogFromPlugins(plugins)
    const component = entries.find((entry) => entry.code === 'demo-component')
    const recipe = recipeOf(component)
    assert.ok(recipe.ok)
    assert.match(recipe.source, /process-value-display/)
    assert.doesNotMatch(recipe.source, /import\(/)
})

/** 租户图元：内容合法才进库；坏数据进 rejected 而不是拖垮整页。 */
test('租户图元按资产内容建条目，坏数据记进 rejected', () => {
    const assets = [
        {
            id: 'asset-1',
            code: 'custom_one',
            name: '自定义一',
            kind: 'SYMBOL',
            revision: '1',
            content: { category: '项目图库', width: 128, height: 128, parts: [framePart], ports: [], signals: [] }
        },
        // 分类为空 → 校验失败。
        {
            id: 'asset-2',
            code: 'custom_bad',
            name: '坏的',
            kind: 'SYMBOL',
            revision: '1',
            content: { category: '', width: 128, height: 128, parts: [framePart] }
        },
        // 非图元资产不参与。
        { id: 'asset-3', code: 'screen', name: '画面', kind: 'SCREEN', revision: '1', content: {} }
    ]
    const { entries, rejected } = catalogFromAssets(assets)
    assert.deepEqual(entries.map((entry) => entry.code), ['custom_one'])
    assert.equal(entries[0].origin, 'tenant')
    assert.equal(entries[0].assetId, 'asset-1')
    assert.equal(rejected.length, 1)
    assert.match(rejected[0], /^custom_bad：/)
})
