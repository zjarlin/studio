import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { draftFromSymbol } from '../frontend/graphics/symbol-editor/symbol-draft.mjs'
import { symbolContentFromHtml } from '../frontend/graphics/symbol-editor/symbol-html-model.mjs'
import { detectSymbolSource, normalizeSymbolSource } from '../frontend/graphics/symbol-editor/symbol-source.mjs'

test('根级 SVG / Vue 自动识别，HTML 内嵌图形不误判', () => {
    for (const source of [
        '<svg/>',
        '\uFEFF<?xml version="1.0"?><!-- icon --><svg/>',
        '```svg\n<svg/>\n```',
        '<path d="M0 0"/>'
    ])
        assert.equal(detectSymbolSource(source), 'svg')
    for (const source of [
        '<template><div/></template>',
        '<script setup>const a=1</script><template>{{a}}</template>',
        '<style>.a{}</style><template/>',
        '```vue\n<template/>\n```'
    ])
        assert.equal(detectSymbolSource(source), 'vue')
    for (const source of [
        '<div><svg/></div>',
        '<!doctype html><html><body><svg/></body></html>',
        '<div><template v-if="a">x</template></div>',
        '<p v-if="a">x</p>',
        // HTML 里为什么不是模板：带 <div> 这类非图形标签，或用了 style / script。
        '<div style="height:100%">x</div>'
    ])
        assert.equal(detectSymbolSource(source), 'html')
    assert.equal(detectSymbolSource('<svg></svg><div>next root</div>'), 'html')
    assert.equal(detectSymbolSource('<svg/><!-- trailing comment -->'), 'svg')
    assert.equal(normalizeSymbolSource('```html\n<b>x</b>\n```'), '<b>x</b>')
})

test('图元模板方言并入源码页：靠模板专有写法而不是标签白名单识别', () => {
    // 模板方言的标志：调色板 token、指令、绑定的属性、插值。标准 SVG 用十六进制色值。
    for (const source of [
        '<template><circle cx="64" cy="64" r="48" fill="body"/></template>',
        '<rect x="8" y="8" width="112" height="112" rx="12" fill="body" stroke="outline" stroke-width="2"/>',
        '<rect x="24" y="88" :width="80 * level / 100" height="10" fill="accent"/>',
        '<path d="M0 0H1V1Z" fill="none" stroke="outline" v-if="on"/>',
        '<g v-for="item in items"><rect x="0" :y="item.y" width="8" height="8" fill="accentDim"/></g>',
        '<rect x="8" y="8" width="4" height="4" fill="none"/><text x="64" y="70">{{ label }}</text>'
    ])
        assert.equal(detectSymbolSource(source), 'template', source)
    // 这些都是标准 SVG 或 Vue SFC，不能被模板方言吞掉。
    assert.equal(detectSymbolSource('<svg viewBox="0 0 128 128"><rect fill="#38bdf8"/></svg>'), 'svg')
    assert.equal(detectSymbolSource('<rect x="8" y="8" width="4" height="4" fill="#38bdf8"/>'), 'svg')
    assert.equal(
        detectSymbolSource('<template><div class="card">{{ label }}</div></template>'),
        'vue'
    )
    assert.equal(
        detectSymbolSource('<script setup>const a=1</script><template>{{a}}</template>'),
        'vue'
    )
    // 块级 `src=` 是 SFC 专有写法（图元模板的外壳不吃属性），必须留给 Vue 编译器
    // 去报「单文件图元没有第二个文件」，不能被模板分支当成纯几何吞掉。
    for (const source of [
        '<template src="./view.html"></template>',
        '<template><div/></template><style src="./theme.css"></style>'
    ])
        assert.equal(detectSymbolSource(source), 'vue', source)
})

test('Vue 原始源码随资产校验与草稿往返保留', () => {
    const vueSource = '<template><b>Vue</b></template>'
    const content = symbolContentFromHtml({
        category: '项目图库',
        source: '<div id="symbol-vue-root"></div><script>void 0</script>',
        vueSource
    })
    const validated = validateSymbolDefinition({
        code: 'custom_vue',
        ...content
    })
    assert.equal(validated.html.vueSource, vueSource)
    assert.equal(
        draftFromSymbol({ kind: 'SYMBOL', code: 'custom_vue', content: validated }).vueSource,
        vueSource
    )
    assert.throws(
        () =>
            validateSymbolDefinition({
                code: 'custom_vue',
                ...content,
                html: { ...content.html, vueSource: 42 }
            }),
        /Vue 源码无效|没有可见内容/
    )
})
