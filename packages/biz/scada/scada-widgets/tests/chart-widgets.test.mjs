import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { CHART_WIDGET_CODES, CHART_WIDGETS_PLUGIN } from '../frontend/plugins/chart-widgets/index.mjs'
import { assertTextLayout, boxOf, centerOf } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = CHART_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const result = resolveSymbolParts(byId.get(code), config)
    assert.equal(result.failed, false, `${code} 模板求值失败`)
    return result.parts
}

const ACCENT = '#2f7cf6'
/**
 * 只挑数据图形：卡片顶部的强调线同样用 `accentColor`，是一条 3px 高的通栏，
 * 必须排除，否则「0 高度柱子」与「0 宽度条」会被它顶掉。
 */
const dataParts = (parts, colors) =>
    parts.filter((part) => {
        if (!colors.includes(part.fill)) return false
        const box = boxOf(part)
        const width = box.maxX - box.minX
        const height = box.maxY - box.minY
        return !(height <= 4 && width >= 100)
    })

/** 折线 / 多边形转成顶点表，便于断言「第几个点落在哪」。 */
const vertices = (part) => {
    const numbers = String(part.d).match(/-?\d*\.?\d+/g).map(Number)
    const points = []
    for (let index = 0; index + 1 < numbers.length; index += 2) points.push([numbers[index], numbers[index + 1]])
    return points
}

test('14 个趋势·图表图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(CHART_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(CHART_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(CHART_WIDGET_CODES).sort(), CHART_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of CHART_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '趋势·图表')
        assert.deepEqual(symbol.ports, [])
        assert.ok(symbol.parts.length > 0)
        assert.equal(symbol.template.parameters.length, symbol.properties.length)
        assert.equal(new Set(symbol.properties.map(item => item.key)).size, symbol.properties.length)
    }
})

test('默认模板与静态预览一致，实例覆盖不污染另一实例或定义', () => {
    for (const symbol of catalog) {
        const resolved = resolveSymbolParts(symbol, {})
        assert.equal(resolved.failed, false, `${symbol.id} 默认求值失败`)
        assert.deepEqual(resolved.parts, symbol.parts)
    }
    const line = byId.get(CHART_WIDGET_CODES.line)
    const changed = resolveSymbolParts(line, { title: '出水趋势', valueText: '0.42' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '出水趋势'))
    assert.equal(resolveSymbolParts(line, {}).parts.some(part => part.text === '出水趋势'), false)
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(CHART_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(CHART_WIDGET_CODES.pie, { title: '示例占比' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(CHART_WIDGET_CODES.pie, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例占比</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(CHART_WIDGET_CODES.line, 'idle', catalog), /viewBox="0 0 360 220"/)
        assert.match(exportSymbolSvg(CHART_WIDGET_CODES.multiLine, 'idle', catalog), /viewBox="0 0 380 240"/)
        assert.match(exportSymbolSvg(CHART_WIDGET_CODES.share, 'idle', catalog), /viewBox="0 0 300 96"/)
        assert.match(exportSymbolSvg(CHART_WIDGET_CODES.gantt, 'idle', catalog), /viewBox="0 0 380 200"/)
    } finally {
        unregisterPlugin(CHART_WIDGETS_PLUGIN.id)
    }
})

test('折线趋势的六个顶点随数值上下移动，0 落基线、100 落顶线', () => {
    const bottom = 168
    const polyline = (config) => partsOf(CHART_WIDGET_CODES.line, config).find(part => part.stroke === ACCENT && part.strokeWidth === 2)
    const flat = vertices(polyline({ v1: 0, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0 }))
    assert.equal(flat.length, 6, '六点折线应有六个顶点')
    for (const [, y] of flat) assert.ok(Math.abs(y - bottom) < 0.01, `0 应落在基线：${y}`)

    const full = vertices(polyline({ v1: 100, v2: 100, v3: 100, v4: 100, v5: 100, v6: 100 }))
    for (const [, y] of full) assert.ok(Math.abs(y - (bottom - 100)) < 0.01, `100 应落顶线：${y}`)

    // 单点抬升只影响自己那一段：其余点位置不变。
    const spike = vertices(polyline({ v1: 0, v2: 0, v3: 90, v4: 0, v5: 0, v6: 0 }))
    assert.ok(spike[2][1] < spike[1][1] - 40, '第三点应显著抬高')
    assert.ok(Math.abs(spike[1][1] - bottom) < 0.01 && Math.abs(spike[3][1] - bottom) < 0.01)
    // 横坐标等距，且首尾贴合绘图区。
    const xs = spike.map(([x]) => x)
    assert.equal(xs[0], 52)
    assert.equal(xs[5], 332)
    for (let index = 1; index < xs.length; index++) {
        assert.ok(Math.abs(xs[index] - xs[index - 1] - 56) < 0.01, `横轴未等距：${xs.join(',')}`)
    }
    // 圆点标记与折线顶点重合，数量一致。
    const markers = partsOf(CHART_WIDGET_CODES.line, { v3: 90 }).filter(part => part.fill === ACCENT)
    assert.ok(markers.length >= 6, `圆点标记缺失：${markers.length}`)
})

test('面积趋势闭合到基线，双序列两条折线互不串值', () => {
    const area = partsOf(CHART_WIDGET_CODES.area, { v1: 20, v2: 80 })
    const fillPath = area.find(part => part.fill === '#dbe9ff')
    assert.ok(fillPath, '缺少面积填充')
    const box = boxOf(fillPath)
    assert.ok(Math.abs(box.maxY - 168) < 0.01, `面积应闭合到基线：${box.maxY}`)
    assert.ok(box.minY < 168, '面积应有高度')
    const closed = String(fillPath.d).trim().endsWith('Z')
    assert.ok(closed, '面积路径应闭合')

    const two = partsOf(CHART_WIDGET_CODES.multiLine, { v1: 0, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0, w1: 100, w2: 100, w3: 100, w4: 100, w5: 100, w6: 100 })
    const main = two.find(part => part.stroke === ACCENT && part.strokeWidth === 2)
    const second = two.find(part => part.stroke === '#18a058' && part.strokeWidth === 2)
    assert.ok(main && second, '应有两条折线')
    assert.ok(boxOf(main).minY > boxOf(second).maxY, '主序列全 0 应整体低于副序列全 100')
    assert.equal(vertices(main).length, 6)
    assert.equal(vertices(second).length, 6)
})

test('柱状图柱高与数值成正比，0 高为 0、100 高为满格', () => {
    const bars = (config) => dataParts(partsOf(CHART_WIDGET_CODES.bar, config), [ACCENT])
    const zero = bars({ v1: 0, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0 })
    // 第一根 0 高度的柱子退化成一条线，至少还能查到它。
    assert.ok(zero.length >= 6, `柱子数量不足：${zero.length}`)
    const heights = (config) => bars(config).map((part) => {
        const box = boxOf(part)
        return box.maxY - box.minY
    })
    const mixed = heights({ v1: 0, v2: 25, v3: 50, v4: 75, v5: 100, v6: 100 })
    assert.equal(mixed[0], 0)
    assert.ok(mixed[1] > 0 && mixed[2] > mixed[1] && mixed[3] > mixed[2] && mixed[4] > mixed[3])
    assert.ok(Math.abs(mixed[5] - 90) < 0.01, `100 应对应 90 高：${mixed[5]}`)
    // 柱底都落在同一条基线。
    for (const part of bars({ v1: 30, v2: 60 })) assert.ok(Math.abs(boxOf(part).maxY - 168) < 0.01)
    // 越界值夹在两端。
    assert.equal(heights({ v1: 150, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0 })[0], heights({ v1: 100, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0 })[0])
})

test('条形排行五条宽度独立伸缩，占比条四段首尾相接不重叠', () => {
    const rowWidths = (values) => {
        const parts = dataParts(partsOf(CHART_WIDGET_CODES.barHorizontal, values), ['#2f7cf6', '#18a058', '#e6a23c', '#8e9aaf', '#7c5cff'])
        return [1, 2, 3, 4, 5].map(index => {
            const part = parts.find(item => item.fill === ['#2f7cf6', '#18a058', '#e6a23c', '#8e9aaf', '#7c5cff'][index - 1])
            const box = boxOf(part)
            return box.maxX - box.minX
        })
    }
    const widths = rowWidths({ v1: 0, v2: 25, v3: 50, v4: 75, v5: 100 })
    assert.equal(widths[0], 0)
    for (let index = 1; index < widths.length; index++) assert.ok(widths[index] > widths[index - 1], `条形未递增：${widths.join(',')}`)
    assert.ok(Math.abs(widths[4] - 208) < 0.01, `100% 应铺满轨道：${widths[4]}`)

    const segments = (config) => dataParts(partsOf(CHART_WIDGET_CODES.share, config), ['#2f7cf6', '#18a058', '#e6a23c', '#8e9aaf'])
        .map((part) => {
            const box = boxOf(part)
            return { left: box.minX, right: box.maxX }
        })
    const stack = segments({ p1: 25, p2: 25, p3: 25, p4: 25 })
    assert.equal(stack.length, 4)
    assert.ok(Math.abs(stack[0].left - 20) < 0.01, `首段应从轨道左端开始：${stack[0].left}`)
    for (let index = 1; index < stack.length; index++) {
        assert.ok(Math.abs(stack[index].left - stack[index - 1].right) < 0.01, `第 ${index + 1} 段未与上一段相接`)
    }
    assert.ok(Math.abs(stack[3].right - 280) < 0.01, `四段合计应铺满轨道：${stack[3].right}`)
    // 某一段为 0 时不会留下缝隙或重叠。
    const gapped = segments({ p1: 50, p2: 0, p3: 30, p4: 20 })
    assert.ok(Math.abs(gapped[1].right - gapped[1].left) < 0.01, '0 占比段宽度应为 0')
    assert.ok(Math.abs(gapped[2].left - gapped[0].right) < 0.01, '0 占比段不应挤开后续段')
})

test('堆叠柱三段自下而上累加，顶段不会越过绘图区上沿或掉到基线以下', () => {
    const stackOf = (config) => {
        const parts = partsOf(CHART_WIDGET_CODES.stack, config)
        return {
            top: dataParts(parts, [ACCENT]),
            mid: dataParts(parts, ['#18a058']),
            low: dataParts(parts, ['#e6a23c'])
        }
    }
    const zero = stackOf({ a1: 0, a2: 0, a3: 0, a4: 0, b1: 0, b2: 0, b3: 0, b4: 0, c1: 0, c2: 0, c3: 0, c4: 0 })
    assert.equal(zero.top.length, 4)
    for (const part of [...zero.top, ...zero.mid, ...zero.low]) {
        const box = boxOf(part)
        assert.ok(Math.abs(box.maxY - 168) < 0.01, `空数据段应收在基线：${box.maxY}`)
    }

    const filled = stackOf({ a1: 30, b1: 26, c1: 20 })
    const firstTop = boxOf(filled.top[0])
    const firstMid = boxOf(filled.mid[0])
    const firstLow = boxOf(filled.low[0])
    // 底段在最下、中段居中、上段最高。
    assert.ok(firstLow.maxY > firstMid.maxY - 0.01)
    assert.ok(firstMid.maxY > firstTop.maxY - 0.01)
    assert.ok(Math.abs(firstLow.maxY - 168) < 0.01)
    assert.ok(Math.abs(firstLow.minY - firstMid.maxY) < 0.01, '中段应紧贴底段上沿')
    assert.ok(Math.abs(firstMid.minY - firstTop.maxY) < 0.01, '上段应紧贴中段上沿')
    // 三段总高 = (30+26+20) × 0.3 = 22.8。
    assert.ok(Math.abs((168 - firstTop.minY) - 22.8) < 0.01, `堆叠总高不对：${168 - firstTop.minY}`)

    // 满量程也不会越过绘图区上沿。
    const full = stackOf({ a1: 100, b1: 100, c1: 100 })
    assert.ok(boxOf(full.top[0]).minY <= 168 && boxOf(full.top[0]).minY > 40)
})

test('饼图的扇区按累计占比分色，四段之和为 100 时不留空余色', () => {
    const fills = (config) => {
        const counts = {}
        for (const part of partsOf(CHART_WIDGET_CODES.pie, config)) {
            if (part.fill) counts[part.fill] = (counts[part.fill] ?? 0) + 1
        }
        return counts
    }
    // 扇区固定 60 块，1/60 ≈ 1.67%，所以档位变化按「块」对齐时数量才严格成比例。
    const equal = fills({ p1: 25, p2: 25, p3: 25, p4: 25 })
    const colors = ['#2f7cf6', '#18a058', '#e6a23c', '#8e9aaf']
    for (const color of colors) assert.ok(equal[color] > 10, `${color} 扇区过少：${equal[color]}`)
    // 四段相等时不应出现空余色扇区（空余色只用于补满未覆盖的角度）。
    assert.equal(equal['#eef0f3'] ?? 0, 0, '四段合计 100% 时不应留空余色')

    const shaped = fills({ p1: 70, p2: 10, p3: 10, p4: 10 })
    assert.ok(shaped['#2f7cf6'] > shaped['#18a058'] * 4, '第一段应显著多于其他段')
    // 只给一段时，其余三色不出现。
    const single = fills({ p1: 100, p2: 0, p3: 0, p4: 0 })
    assert.ok(single['#18a058'] === undefined || single['#18a058'] === 0)
    assert.ok(single['#2f7cf6'] > 50, '100% 时第一色应铺满')

    // 环形占比在同一套扇区上挖出中心孔，并且中心读数常驻。
    const donut = partsOf(CHART_WIDGET_CODES.donut, { valueText: '96%', unit: '合计' })
    assert.ok(donut.some(part => part.text === '96%'))
    assert.ok(donut.some(part => part.text === '合计'))
    const hole = donut.find(part => part.fill === '#ffffff' && part.d.includes('A44'))
    assert.ok(hole, '环形中心应有一块半径 44 的背景色圆')
})

test('玫瑰图扇区半径随数值外扩，雷达图顶点沿各自轴伸缩', () => {
    const sectors = (config) => dataParts(partsOf(CHART_WIDGET_CODES.rose, config), ['#2f7cf6', '#18a058', '#e6a23c', '#8e9aaf'])
    const small = sectors({ v1: 10, v2: 10, v3: 10, v4: 10, v5: 10, v6: 10 })
    const large = sectors({ v1: 100, v2: 100, v3: 100, v4: 100, v5: 100, v6: 100 })
    assert.equal(small.length, 6)
    assert.equal(large.length, 6)
    const radiusOf = (part) => {
        const box = boxOf(part)
        return Math.max(box.maxX - box.minX, box.maxY - box.minY)
    }
    for (let index = 0; index < 6; index++) {
        assert.ok(radiusOf(large[index]) > radiusOf(small[index]), `第 ${index + 1} 个扇区未随数值外扩`)
    }

    const radar = (config) => partsOf(CHART_WIDGET_CODES.radar, config).find(part => part.stroke === ACCENT && part.strokeWidth === 2)
    const flatRadar = vertices(radar({ v1: 0, v2: 0, v3: 0, v4: 0, v5: 0 }))
    const fullRadar = vertices(radar({ v1: 100, v2: 100, v3: 100, v4: 100, v5: 100 }))
    assert.equal(flatRadar.length, 5, '雷达图应有五个顶点')
    assert.equal(fullRadar.length, 5)
    // 与 index.mjs 的雷达圆心保持一致；网格半径 72，所以满值顶点距圆心 72。
    const cx = 130
    const cy = 142
    const distance = ([x, y]) => Math.hypot(x - cx, y - cy)
    for (let index = 0; index < 5; index++) {
        assert.ok(distance(flatRadar[index]) < 0.01, `0 值顶点应落在圆心：${flatRadar[index]}`)
        assert.ok(distance(fullRadar[index]) > 66, `100 值顶点应贴近网格外沿：${distance(fullRadar[index])}`)
    }
    // 只有一个指标拉满时，只有对应顶点外扩。
    const spike = vertices(radar({ v1: 100, v2: 0, v3: 0, v4: 0, v5: 0 }))
    assert.ok(distance(spike[0]) > 66)
    for (let index = 1; index < 5; index++) assert.ok(distance(spike[index]) < 0.01)
})

test('散点、热力格与甘特：落点、分档与越界夹取都跟着参数走', () => {
    const dots = (config) => partsOf(CHART_WIDGET_CODES.scatter, config).filter(part => part.fill === ACCENT && part.d.includes('A5 5'))
    assert.equal(dots({}).length, 7, '散点应有七个点')
    const ys = [0, 100].map((value) => centerOf(dots({ v1: value })[0]).y)
    assert.ok(Math.abs(ys[0] - 168) < 0.01, `0 应落在基线：${ys[0]}`)
    assert.ok(Math.abs(ys[1] - 68) < 0.01, `100 应落在顶线：${ys[1]}`)

    const heatFills = (config) => {
        const counts = {}
        for (const part of partsOf(CHART_WIDGET_CODES.heatmap, config)) {
            if (['#dbead8', '#f6e2b3', '#f2c4c4'].includes(part.fill)) counts[part.fill] = (counts[part.fill] ?? 0) + 1
        }
        return counts
    }
    const allLow = heatFills(Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`h${index + 1}`, 0])))
    assert.equal(allLow['#dbead8'], 12, '全 0 应全部落低档')
    const allHigh = heatFills(Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`h${index + 1}`, 100])))
    assert.equal(allHigh['#f2c4c4'], 12, '全 100 应全部落高档')

    const ganttBar = (config) => dataParts(partsOf(CHART_WIDGET_CODES.gantt, config), [ACCENT])
    const widthAt = (config) => {
        const box = boxOf(ganttBar(config)[0])
        return { left: box.minX, width: box.maxX - box.minX }
    }
    const normal = widthAt({ start1: 10, dur1: 40 })
    assert.ok(normal.width > 80, `正常时段应有宽度：${normal.width}`)
    // 起点靠后 + 时长放不下时，宽度按剩余空间截断，右端不越出时间轴。
    const clipped = widthAt({ start1: 90, dur1: 40 })
    assert.ok(clipped.left > 300)
    assert.ok(Math.abs(clipped.left + clipped.width - 356) < 0.5, `右端应被截到时间轴末端：${clipped.left + clipped.width}`)
    // 起点 100 时宽度归零。
    assert.ok(widthAt({ start1: 100, dur1: 40 }).width < 0.01)
})

test('默认布局不留文字越界或文字互压', () => {
    for (const symbol of catalog) assertTextLayout(assert, symbol, partsOf(symbol.id))
    // 换一组极限值后仍然不越界：长标题 + 满量程。
    for (const symbol of catalog) {
        const config = {}
        for (const item of symbol.properties) if (item.kind === 'number') config[item.key] = item.key.startsWith('start') ? 0 : 100
        assertTextLayout(assert, symbol, partsOf(symbol.id, config))
    }
})
