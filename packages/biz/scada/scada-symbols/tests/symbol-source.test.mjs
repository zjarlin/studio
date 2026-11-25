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
        '<p v-if="a">x</p>'
    ])
        assert.equal(detectSymbolSource(source), 'html')
    assert.equal(detectSymbolSource('<svg></svg><div>next root</div>'), 'html')
    assert.equal(detectSymbolSource('<svg/><!-- trailing comment -->'), 'svg')
    assert.equal(normalizeSymbolSource('```html\n<b>x</b>\n```'), '<b>x</b>')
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
