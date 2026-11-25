import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { SVG_SYMBOL_PROMPT, svgPreview, svgStateFromContent, symbolContentFromSvg } from '../frontend/graphics/symbol-editor/svg-symbol-model.mjs'

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect x="8" y="8" width="84" height="84" rx="10" fill="#38bdf8" stroke="#0f172a" stroke-width="4"/>
  <text x="50" y="56" font-size="18" text-anchor="middle" fill="#ffffff">P-01</text>
</svg>`

test('SVG 源码落成 SYMBOL content，并保留源码供再次编辑', () => {
    const content = symbolContentFromSvg({ category: '项目图库', source: SVG, ports: [], signals: [] })
    assert.equal(content.width, 128)
    assert.equal(content.height, 128)
    assert.equal(content.parts.length, 2)
    assert.deepEqual(content.svg, { source: SVG })
    // 落库前必须过共享严格校验，不能绕过图元协议。
    const definition = validateSymbolDefinition({ code: 'custom_p01', name: '泵', ...content })
    assert.equal(definition.svg.source, SVG)
    assert.equal(definition.parts[0].fill, 'accent')
})

test('空源码与不可解析内容直接报错，不生成空图元', () => {
    assert.throws(() => symbolContentFromSvg({ category: 'c', source: '   ' }), /SVG 内容为空/)
    assert.throws(() => symbolContentFromSvg({ category: 'c', source: '<svg></svg>' }), /没有可绘制的图形/)
})

test('模板、HTML 与 SVG 三选一由共享校验拦住', () => {
    const base = {
        code: 'custom_mix',
        category: 'c',
        width: 128,
        height: 128,
        parts: [{ id: 'a', d: 'M0 0', fill: 'outline', stroke: 'none', strokeWidth: 0 }],
        ports: [],
        signals: [],
        svg: { source: SVG }
    }
    assert.throws(
        () => validateSymbolDefinition({ ...base, template: { source: '<rect/>', parameters: [] } }),
        /四选一/
    )
})

test('从已保存 content 还原编辑器状态', () => {
    assert.equal(svgStateFromContent({ svg: { source: SVG } }).source, SVG)
    assert.equal(svgStateFromContent({ parts: [] }).source, '')
})

test('给 AI 的提示词固定说明输出格式与限制', () => {
    assert.match(SVG_SYMBOL_PROMPT, /viewBox="0 0 128 128"/)
    assert.match(SVG_SYMBOL_PROMPT, /不要用 use、symbol/)
})

test('预览使用图元尺寸而不是 viewBox 尺寸', () => {
    const preview = svgPreview(SVG, 64, 64)
    assert.equal(preview.scale, 64 / 100)
    assert.equal(preview.parts.length, 2)
})
