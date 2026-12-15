import test from 'node:test'
import assert from 'node:assert/strict'
import { renderCadSvg, simplifyPoints } from '../frontend/graphics/cad-import/svg.mjs'

// 底图路径的核心约束：复用 `collectDxfItems` 的几何，输出一条紧凑 SVG。
// 它不是测绘数据，而是给屏幕看的图纸；折线抽稀、视口裁剪和外飞点剔除都必须
// 在「图幅主体仍然可读」的前提下发生。
const dxf = (entities, blocks = '') => `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`
const line = (x1, y1, x2, y2, layer = 'PIPE', handle = 'A') =>
    `0\nLINE\n5\n${handle}\n8\n${layer}\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`
const text = (x, y, value, layer = 'TEXT', handle = 'T') =>
    `0\nTEXT\n5\n${handle}\n8\n${layer}\n10\n${x}\n20\n${y}\n40\n20\n1\n${value}\n`
const pathData = (svg) => svg.match(/<path[^>]* d="([^"]*)"/)?.[1] ?? ''
const moves = (svg) => (pathData(svg).match(/M/g) ?? []).length

test('renderCadSvg 输出路径与文字，并转义 XML 特殊字符', () => {
    const result = renderCadSvg(
        dxf(line(0, 0, 100, 0) + line(100, 0, 100, 100) + text(10, 20, 'A & B <C>')),
        { width: 320, height: 320, stroke: '#123456', textFill: '#654321' }
    )
    assert.match(result.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="320" height="320"/)
    assert.equal(moves(result.svg), 2)
    assert.ok(result.svg.includes('stroke="#123456"'))
    assert.ok(result.svg.includes('fill="#654321"'))
    assert.ok(result.svg.includes('A &amp; B &lt;C&gt;'))
    assert.equal(result.svg.includes('A & B <C>'), false)
})

test('simplifyPoints 保留首尾与拐点，抽掉近共线点', () => {
    const points = [
        { x: 0, y: 0 },
        { x: 1, y: 0.05 },
        { x: 2, y: 0 },
        { x: 3, y: 5 },
        { x: 4, y: 0 }
    ]
    const simplified = simplifyPoints(points, 0.1)
    assert.deepEqual(simplified, [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 3, y: 5 },
        { x: 4, y: 0 }
    ])
    assert.deepEqual(simplifyPoints([{ x: 0, y: 0 }, { x: 0, y: 1 }], 0.35), [{ x: 0, y: 0 }, { x: 0, y: 1 }])
})

test('viewport 只渲染图幅内的对象，并铺满输出画布', () => {
    const result = renderCadSvg(
        dxf(line(0, 0, 100, 0, 'PIPE', 'IN') + line(1000, 0, 1100, 0, 'PIPE', 'OUT') + text(10, 20, '图幅内')),
        { width: 320, height: 320, viewport: { minX: 0, minY: 0, maxX: 100, maxY: 100 } }
    )
    assert.equal(moves(result.svg), 1)
    assert.equal(pathData(result.svg), 'M0 320L320 320')
    assert.ok(result.svg.includes('图幅内'))
    assert.equal(result.svg.includes('1000'), false)
})

test('视口内没有几何时明确报 empty，而不是静默输出空白底图', () => {
    assert.throws(
        () => renderCadSvg(dxf(line(1000, 0, 1100, 0)), {
            width: 320,
            height: 320,
            viewport: { minX: 0, minY: 0, maxX: 100, maxY: 100 }
        }),
        (error) => error.code === 'empty'
    )
})

test('远离图面的飞点不参与视口分位，主体不会被缩成一条细线', () => {
    // 1200 条主体竖线（2400 个点）才让 99.9% 分位有足够样本剔除两条飞点。
    // 若直接取 min/max，x 的跨度会从 119 变成 100 万，主体在 320px 画布上只剩几像素。
    let body = ''
    for (let index = 0; index < 1200; index++) body += line(index, 0, index, 100, 'MAIN', String(index))
    body += line(1000000, 0, 1000000, 100, 'FAR', 'Z')
    const result = renderCadSvg(dxf(body), { width: 320, height: 320 })
    assert.equal(moves(result.svg), 1200)
    assert.equal(result.svg.includes('1000000'), false)
    const coordinates = [...pathData(result.svg).matchAll(/-?\d+/g)].map((match) => Math.abs(Number(match[0])))
    assert.ok(Math.max(...coordinates) <= 288, '主体应铺到画布 32..288 的内容区')
})

test('底图不受 500 个可编辑对象限制', () => {
    const body = Array.from({ length: 501 }, (_, index) => line(index, 0, index, 10, 'MAIN', String(index))).join('')
    const result = renderCadSvg(dxf(body), { width: 320, height: 320 })
    assert.equal(moves(result.svg), 501)
})
