import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { resolveSymbolHtml } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import {
    htmlParameters,
    htmlPreview,
    symbolContentFromHtml
} from '../frontend/graphics/symbol-editor/symbol-html-model.mjs'

test('运行变量与脚本派生变量都不生成参数', () => {
    assert.deepEqual(
        htmlParameters('<b>{{ value }} {{ temp }} {{ title }}</b>', [], 'temp = value + 1'),
        [{ name: 'title', type: 'string', value: '' }]
    )
})

test('预览先跑取值脚本再渲染 HTML', () => {
    const html = htmlPreview(
        '<b>{{ value > 80 ? "高温" : "正常" }} {{ statusText }}</b>',
        [],
        { value: 85.26 },
        'statusText = value > 120 ? "超高温" : "偏高"'
    )
    assert.ok(html.includes('高温'))
    assert.ok(html.includes('偏高'))
})

test('保存的 HTML 图元带 script，并能被运行期与共享校验接受', () => {
    const content = symbolContentFromHtml({
        category: '项目图库',
        source: '<b>{{ temp }} {{ statusText }}</b>',
        parameters: [],
        script: 'temp = value\nstatusText = temp > 80 ? "高温" : "正常"'
    })
    const validated = validateSymbolDefinition({ code: 'custom_script', name: '脚本图元', ...content })
    assert.equal(validated.html.script, 'temp = value\nstatusText = temp > 80 ? "高温" : "正常"')
    assert.deepEqual(resolveSymbolHtml(validated, {}, { value: 90 }), {
        html: '<b>90 高温</b>',
        failed: false
    })
})

test('注入引擎后图元取值脚本与脚本资产同一套语法（可 for 遍历）', async () => {
    const { setHtmlScriptEngine } = await import(
        '../../../../common/components/canvas-kernel/frontend/template/html-symbol.mjs'
    )
    const { htmlScriptEngine } = await import('../../scada-kernel/frontend/runtime/html-script-engine.mjs')
    setHtmlScriptEngine(htmlScriptEngine)
    try {
        const html = htmlPreview(
            '<b>{{ total }} / {{ names }}</b>',
            [],
            { rows: [{ v: 1 }, { v: 2 }], tags: ['A', 'B'] },
            'total = 0\nfor i = 0 to Count(rows) - 1\ntotal = total + rows[i].v\nnext\nnames = Join(tags, "、")'
        )
        assert.ok(html.includes('3'))
        assert.ok(html.includes('A、B'))
    } finally {
        setHtmlScriptEngine(null)
    }
})

test('截图里的裸 <path> 片段：保存后运行态快照自带 <svg> 外壳', () => {
    // 用户在「新建项目图元 → HTML」粘的就是这种内容：一串自闭合 path，没有 <svg>。
    const source =
        '<path d="M10 20L110 120Z" fill="#d4c4a0" opacity="0.5"/>' +
        '<path d="M40 30L90 60Z" fill="#fff2d7" opacity="0.4"/>'
    const content = symbolContentFromHtml({ category: '项目图库', width: 128, height: 128, source })
    const validated = validateSymbolDefinition({ code: 'custom_bare', name: '裸路径图元', ...content })
    assert.equal(validated.html.source, source)
    const resolved = resolveSymbolHtml(validated, {}, {})
    assert.equal(resolved.failed, false)
    assert.ok(resolved.html.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="'))
    assert.ok(resolved.html.includes('<path d="M10 20L110 120Z"'))
    // 预览与保存走同一条路径，编辑器不会「保存正常、画面空白」。
    assert.ok(htmlPreview(source, [], {}).startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))
})

test('混排 HTML 的片段不会被误包成 <svg>', () => {
    const source = '<div><span>泵 1</span><path d="M0 0L10 10"/></div>'
    assert.equal(symbolContentFromHtml({ category: '项目图库', source }).html.source, source)
    assert.ok(htmlPreview(source, [], {}).startsWith('<div>'))
})

test('大型 HTML 预览保留内联动画脚本与 SVG 定义，保存保留原文', () => {
    const source = '<svg viewBox="0 0 100 100"><defs><linearGradient id="sky"><stop stop-color="#123456"/></linearGradient>' +
        '<path id="shape" d="M0 0L100 100"/></defs><use href="#shape" fill="url(#sky)"/></svg>' +
        '<!--' + 'x'.repeat(2_400_000) + '--><script>document.querySelector("svg").dataset.ready = "yes"</script>'
    const preview = htmlPreview(source, [])
    assert.ok(preview.includes('<linearGradient id="sky">'))
    assert.ok(preview.includes('<use href="#shape"'))
    assert.ok(preview.includes('<script>document.querySelector("svg").dataset.ready = "yes"</script>'))
    const content = symbolContentFromHtml({ category: '项目图库', source })
    assert.equal(validateSymbolDefinition({ code: 'custom_large_html', ...content }).html.source, source)
})

test('源码包与编译HTML一起进入保存载荷，非法包拒绝保存', () => {
    const sourcePackage = {
        version: 1, entry: 'Main.vue', dependencies: ['vue'],
        files: [{ path: 'Main.vue', content: '<template><b>源码</b></template>' }]
    }
    const content = symbolContentFromHtml({ source: '<b>编译产物</b>', sourcePackage, ports: [{ id: 'in', x: 1, y: 2 }] })
    assert.deepEqual(content.html.sourcePackage, sourcePackage)
    assert.equal(content.html.source, '<b>编译产物</b>')
    assert.deepEqual(content.ports, [{ id: 'in', x: 1, y: 2 }])
    content.html.sourcePackage.files[0].content = '另一个版本'
    assert.equal(sourcePackage.files[0].content, '<template><b>源码</b></template>')
    assert.throws(() => symbolContentFromHtml({ source: '<b>x</b>', sourcePackage: { ...sourcePackage, entry: 'Missing.vue' } }), /入口/)
})

test('源码包总资产按JSON UTF-8字节拒绝超限，不截断', () => {
    const sourcePackage = {
        version: 1, entry: 'Main.vue', dependencies: ['vue'],
        files: [{ path: 'Main.vue', content: '<template><b>x</b></template>' }]
    }
    assert.throws(() => symbolContentFromHtml({ source: '<b>' + '"'.repeat(2200000) + '</b>', sourcePackage }), /4 MiB/)
})
