import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { GAUGE_WIDGET_CODES, GAUGE_WIDGETS_PLUGIN } from '../frontend/plugins/gauge-widgets/index.mjs'
import { assertTextLayout, boxOf, lineAngle } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = GAUGE_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const result = resolveSymbolParts(byId.get(code), config)
    assert.equal(result.failed, false, `${code} 模板求值失败`)
    return result.parts
}

const ACCENT = '#2f7cf6'
const TRACK = '#eef0f3'

test('14 个仪表·数值图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(GAUGE_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(GAUGE_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(GAUGE_WIDGET_CODES).sort(), GAUGE_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of GAUGE_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '仪表·数值')
        assert.equal(symbol.ports.length, 0)
        assert.ok(symbol.parts.length > 0)
        assert.equal(symbol.template.parameters.length, symbol.properties.length)
        assert.equal(new Set(symbol.properties.map(item => item.key)).size, symbol.properties.length)
    }
})

test('默认模板与静态预览一致，实例覆盖不污染另一实例或定义', () => {
    for (const symbol of catalog) {
        const resolved = resolveSymbolParts(symbol, {})
        assert.equal(resolved.failed, false)
        assert.deepEqual(resolved.parts, symbol.parts)
    }
    const card = byId.get(GAUGE_WIDGET_CODES.valueCard)
    const changed = resolveSymbolParts(card, { title: '出口浊度', valueText: '0.42', unit: 'NTU' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '出口浊度'))
    assert.equal(resolveSymbolParts(card, {}).parts.some(part => part.text === '出口浊度'), false)
    assert.ok(card.parts.some(part => part.text === '出口压力'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(GAUGE_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(GAUGE_WIDGET_CODES.valuePair, { title: '示例对比' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(GAUGE_WIDGET_CODES.valuePair, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例对比</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(GAUGE_WIDGET_CODES.dial, 'idle', catalog), /viewBox="0 0 240 200"/)
        assert.match(exportSymbolSvg(GAUGE_WIDGET_CODES.level, 'idle', catalog), /viewBox="0 0 120 240"/)
        assert.match(exportSymbolSvg(GAUGE_WIDGET_CODES.grid, 'idle', catalog), /viewBox="0 0 320 180"/)
    } finally {
        unregisterPlugin(GAUGE_WIDGETS_PLUGIN.id)
    }
})

test('指针表按档位挑一根指针，角度等距递增且首尾对称', () => {
    for (const [code, stops] of [[GAUGE_WIDGET_CODES.dial, 21], [GAUGE_WIDGET_CODES.half, 11]]) {
        const symbol = byId.get(code)
        const angles = []
        for (let level = 1; level <= stops; level++) {
            const pointers = partsOf(code, { level }).filter(part => part.stroke === ACCENT && part.strokeWidth === 3)
            assert.equal(pointers.length, 1, `${code} 档位 ${level} 应只有一根指针，实际 ${pointers.length}`)
            const box = boxOf(pointers[0])
            assert.ok(box.minX >= 0 && box.maxX <= symbol.width && box.minY >= 0 && box.maxY <= symbol.height, `${code} 指针越界`)
            angles.push(lineAngle(pointers[0]))
        }
        for (let i = 1; i < angles.length; i++) {
            assert.ok(angles[i] > angles[i - 1] + 1, `${code} 指针未随档位递增：${angles.map(v => v.toFixed(1)).join(',')}`)
        }
        const step = angles[1] - angles[0]
        for (let i = 1; i < angles.length; i++) {
            assert.ok(Math.abs(angles[i] - angles[i - 1] - step) < 0.5, `${code} 档间距不均匀`)
        }
        assert.ok(Math.abs(angles[0] + angles[angles.length - 1]) < 0.5, `${code} 首尾档未关于正上方对称`)
        // 满量程刻度数字常驻，不随档位增减。
        assert.ok(partsOf(code, { level: 1 }).some(part => part.text === '100'), `${code} 缺少满量程数字`)
        assert.ok(partsOf(code, { level: 1 }).some(part => part.text === '50'), `${code} 缺少中间刻度数字`)
    }
})

test('圆环进度与分段进度按档位点亮，越界档位不会点亮多余格', () => {
    const ring = code => partsOf(code, {})
    const litRing = level => partsOf(GAUGE_WIDGET_CODES.ring, { level })
        .filter(part => part.stroke === ACCENT && part.strokeWidth === 7).length
    assert.equal(litRing(0), 0)
    assert.equal(litRing(1), 1)
    assert.equal(litRing(24), 24)
    assert.equal(litRing(999), 24, '越界档位应按满格收敛')
    assert.equal(ring(GAUGE_WIDGET_CODES.ring).filter(part => part.stroke === '#e4e7ed' && part.strokeWidth === 7).length, 8)

    const litSegment = (level, fill) => partsOf(GAUGE_WIDGET_CODES.segment, { level })
        .filter(part => part.fill === fill && part.text === undefined).length
    assert.equal(litSegment(0, ACCENT), 0)
    assert.equal(litSegment(12, ACCENT), 12)
    // 13–17 格是警告黄，18–20 格是报警红：分区边界不能串格。
    assert.equal(litSegment(12, '#e6a23c'), 0)
    assert.equal(litSegment(13, '#e6a23c'), 1)
    assert.equal(litSegment(17, '#e6a23c'), 5)
    assert.equal(litSegment(17, '#e74c3c'), 0)
    assert.equal(litSegment(18, '#e74c3c'), 1)
    assert.equal(litSegment(20, '#e74c3c'), 3)
    assert.equal(litSegment(999, '#e74c3c'), 3)
})

test('连续条形与竖直液位按百分比伸缩，越界值夹在两端', () => {
    const barFill = percent => partsOf(GAUGE_WIDGET_CODES.bar, { percent })
        .filter(part => part.fill === ACCENT)[0]
    const widths = [0, 25, 50, 75, 100].map(percent => boxOf(barFill(percent)).maxX - boxOf(barFill(percent)).minX)
    for (let i = 1; i < widths.length; i++) assert.ok(widths[i] > widths[i - 1], `条形进度未随百分比增长：${widths.join(',')}`)
    assert.equal(widths[0], 0)
    assert.ok(Math.abs(widths[4] - 268) < 0.01, '100% 应铺满轨道')
    assert.equal(widths[4], (boxOf(barFill(150)).maxX - boxOf(barFill(150)).minX), '超过 100 应按 100 处理')
    assert.equal(widths[0], (boxOf(barFill(-20)).maxX - boxOf(barFill(-20)).minX), '小于 0 应按 0 处理')

    const levelFill = percent => partsOf(GAUGE_WIDGET_CODES.level, { percent })
        .filter(part => part.fill === ACCENT && part.height === undefined)
    const heights = [0, 25, 50, 75, 100].map(percent => {
        const box = boxOf(levelFill(percent)[0])
        return box.maxY - box.minY
    })
    for (let i = 1; i < heights.length; i++) assert.ok(heights[i] > heights[i - 1], `液位未随百分比增长：${heights.join(',')}`)
    assert.equal(heights[0], 0)
    assert.ok(Math.abs(heights[4] - 168) < 0.01, '100% 应灌满罐体')
    // 液面不得越过罐体上下沿。
    const full = boxOf(levelFill(100)[0])
    assert.ok(full.minY >= 30 && full.maxY <= 198, `液面越出罐体：${full.minY}–${full.maxY}`)
})

test('累计计数器按十进制位取数，前导位保留 0', () => {
    const digits = value => partsOf(GAUGE_WIDGET_CODES.counter, { value })
        .filter(part => part.fontSize === 26)
        .map(part => part.text)
    assert.deepEqual(digits(128430), ['1', '2', '8', '4', '3', '0'])
    assert.deepEqual(digits(5), ['0', '0', '0', '0', '0', '5'])
    assert.deepEqual(digits(0), ['0', '0', '0', '0', '0', '0'])
    assert.deepEqual(digits(999999), ['9', '9', '9', '9', '9', '9'])
})

test('四联仪表四块表各走自己的档位与颜色', () => {
    const parts = partsOf(GAUGE_WIDGET_CODES.grid, { level1: 8, level2: 1, level3: 4, level4: 8 })
    const lit = color => parts.filter(part => part.stroke === color && part.strokeWidth === 5).length
    assert.equal(lit('#2f7cf6'), 16, '一、四两路都是 8 格')
    assert.equal(lit('#18a058'), 1, '第二路只有 1 格')
    assert.equal(lit('#e6a23c'), 4, '第三路 4 格')
    // 四块表的读数与名称各自独立。
    for (const text of ['进水', '出水', '加药', '回流']) {
        assert.ok(parts.some(part => part.text === text), `缺少 ${text}`)
    }
})

test('差值数值按变化量正负换箭头，双值对比左右互不串位', () => {
    const up = partsOf(GAUGE_WIDGET_CODES.delta, { delta: 2.3, upColor: '#e74c3c', downColor: '#18a058' })
    const down = partsOf(GAUGE_WIDGET_CODES.delta, { delta: -2.3, upColor: '#e74c3c', downColor: '#18a058' })
    assert.equal(up.filter(part => part.fill === '#e74c3c').length, 1, '正值应只画上升箭头')
    assert.equal(up.filter(part => part.fill === '#18a058').length, 0)
    assert.equal(down.filter(part => part.fill === '#18a058').length, 1, '负值应只画下降箭头')
    assert.equal(down.filter(part => part.fill === '#e74c3c').length, 0)
    // 上升箭头尖朝上（最小 y 在上），下降箭头尖朝下。
    const upBox = boxOf(up.filter(part => part.fill === '#e74c3c')[0])
    const downBox = boxOf(down.filter(part => part.fill === '#18a058')[0])
    assert.ok(upBox.maxY - upBox.minY > 0 && downBox.maxY - downBox.minY > 0)

    const pair = partsOf(GAUGE_WIDGET_CODES.valuePair, {})
    const left = pair.find(part => part.text === '68.5')
    const right = pair.find(part => part.text === '52.1')
    assert.ok(left.x < right.x, '左读数应在分隔线左侧')
    assert.ok(left.x < 150 && right.x > 150)
})

test('状态数值与阈值刻度条：颜色和阈值位置都来自参数', () => {
    const status = partsOf(GAUGE_WIDGET_CODES.statusValue, { statusColor: '#e6a23c', statusText: '偏高一档' })
    assert.ok(status.some(part => part.fill === '#e6a23c'), '状态条未使用配置色')
    assert.equal(status.filter(part => part.fill === '#e6a23c').length, 2, '状态条与状态文字应同为配置色')
    assert.ok(status.some(part => part.text === '偏高一档'))

    const bar = partsOf(GAUGE_WIDGET_CODES.thresholdBar, { percent: 0 })
    const marks = bar.filter(part => part.stroke === '#303133' && part.strokeWidth === 1)
    assert.equal(marks.length, 4, '四条阈值线应常驻')
    const xs = marks.map(part => boxOf(part).minX).sort((a, b) => a - b)
    assert.deepEqual(xs.map(Math.round), [56, 123, 204, 257], `阈值线位置不对：${xs.join(',')}`)
    for (const text of ['LOLO', 'LO', 'HI', 'HIHI']) assert.ok(bar.some(part => part.text === text), `缺少 ${text}`)
    // 0% 与 100% 的填充宽度单调增长，且不越过轨道右端。
    const widthOf = percent => {
        const fill = partsOf(GAUGE_WIDGET_CODES.thresholdBar, { percent }).filter(part => part.fill === ACCENT)[0]
        return boxOf(fill).maxX - boxOf(fill).minX
    }
    assert.ok(widthOf(100) > widthOf(50) && widthOf(50) > widthOf(0))
    assert.ok(Math.abs(widthOf(100) - 268) < 0.01)
})

test('默认布局不留文字越界或文字互压', () => {
    for (const symbol of catalog) assertTextLayout(assert, symbol, partsOf(symbol.id))
})
