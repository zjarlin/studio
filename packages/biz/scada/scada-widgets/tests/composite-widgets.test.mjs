import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { COMPOSITE_WIDGET_CODES, COMPOSITE_WIDGETS_PLUGIN } from '../frontend/plugins/composite-widgets/index.mjs'

const catalog = COMPOSITE_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('26 个组合控件编码唯一，参数与声明一一对应', () => {
    assert.equal(COMPOSITE_WIDGETS_PLUGIN.symbols.length, 26)
    assert.equal(new Set(COMPOSITE_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 26)
    assert.deepEqual(Object.values(COMPOSITE_WIDGET_CODES).sort(), COMPOSITE_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of COMPOSITE_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '组合控件')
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
    const panel = byId.get(COMPOSITE_WIDGET_CODES.devicePanel)
    const changed = resolveSymbolParts(panel, { background: '#123456' })
    assert.equal(changed.failed, false)
    assert.equal(changed.parts[0].fill, '#123456')
    assert.equal(resolveSymbolParts(panel, {}).parts[0].fill, '#ffffff')
    assert.equal(panel.parts[0].fill, '#ffffff')
})

test('注册、归一化和 JSON 重载保留外观，SVG 使用真实尺寸与转义后的颜色', () => {
    registerPlugins(COMPOSITE_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(COMPOSITE_WIDGET_CODES.dataTable, {
            background: '#123456',
            title: '示例数据'
        })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(COMPOSITE_WIDGET_CODES.dataTable, 'idle', 'test', catalog, reloaded)
        assert.match(svg, /fill="#123456"/)
        assert.match(svg, />示例数据</)
        assert.doesNotMatch(svg, /undefined/)
        assert.match(exportSymbolSvg(COMPOSITE_WIDGET_CODES.dataTable, 'idle', catalog), /viewBox="0 0 400 200"/)
    } finally {
        unregisterPlugin(COMPOSITE_WIDGETS_PLUGIN.id)
    }
})

test('启动条件按布尔值切换勾叉，并汇总满足数量', () => {
    const symbol = byId.get(COMPOSITE_WIDGET_CODES.startConditions)
    const pending = resolveSymbolParts(symbol, {})
    assert.equal(pending.failed, false)
    assert.equal(pending.parts.filter(part => part.d?.startsWith('M 20 ') && part.stroke === '#18a058').length, 3)
    assert.equal(pending.parts.filter(part => part.d?.startsWith('M 21 121 ')).length, 1)
    assert.ok(pending.parts.some(part => part.text === '3/4 条件满足 · 暂不可启动'))

    const ready = resolveSymbolParts(symbol, { c3: true })
    assert.equal(ready.parts.filter(part => part.d?.startsWith('M 20 ') && part.stroke === '#18a058').length, 4)
    assert.equal(ready.parts.filter(part => part.stroke === '#909399' && part.d?.includes('M 21 121')).length, 0)
    assert.ok(ready.parts.some(part => part.text === '4/4 条件满足 · 可以启动'))
})

test('开关圆点随状态移动且不产生越界图形，折叠面板隐藏正文', () => {
    const switchSymbol = byId.get(COMPOSITE_WIDGET_CODES.switchCard)
    for (const [switchOn, handleStart, pillFill, label] of [
        [false, 'M224 95A12 12', '#dcdfe6', '已停止'],
        [true, 'M252 95A12 12', '#2f7cf6', '运行中']
    ]) {
        const result = resolveSymbolParts(switchSymbol, { switchOn })
        assert.equal(result.failed, false)
        assert.ok(result.parts.some(part => part.d?.startsWith(handleStart)))
        assert.ok(result.parts.some(part => part.fill === pillFill))
        assert.ok(result.parts.some(part => part.text === label))
        assert.equal(result.parts.some(part => part.d?.startsWith('M-12 ')), false)
    }

    const collapse = byId.get(COMPOSITE_WIDGET_CODES.collapsePanel)
    const expanded = resolveSymbolParts(collapse, {})
    assert.ok(expanded.parts.some(part => part.text === '5 s'))
    const collapsed = resolveSymbolParts(collapse, { expanded: false })
    assert.equal(collapsed.parts.some(part => part.text === '5 s'), false)
    assert.ok(collapsed.parts.some(part => part.text === '高级参数'))
})

test('进度条与滑块把越界进度收敛到 0–100，手柄随进度单调移动', () => {
    const progressSymbol = byId.get(COMPOSITE_WIDGET_CODES.progressCard)
    const bar = (value) => resolveSymbolParts(progressSymbol, { progress: value })
        .parts.find(part => part.fill === '#2f7cf6' && part.d?.includes('87')).d
    assert.equal(bar(-20), bar(0))
    assert.equal(bar(150), bar(100))
    assert.notEqual(bar(40), bar(70))

    const sliderSymbol = byId.get(COMPOSITE_WIDGET_CODES.sliderField)
    // 手柄是描边小圆：stroke 必须是真实颜色（默认强调色 #2f7cf6），
    // 不能是参数名 'accentColor' —— 那会让浏览器把整圈描边当成非法值丢掉。
    const handle = (value) => resolveSymbolParts(sliderSymbol, { progress: value })
        .parts.find(item => item.d?.includes('A11 11 0 1 0') && item.stroke === '#2f7cf6')
    assert.ok(handle(50), '手柄描边应解析成真实颜色而不是参数名')
    const handleX = (value) => Number(/^M(\d+(?:\.\d+)?) /.exec(handle(value).d)[1])
    assert.ok(handleX(0) < handleX(50) && handleX(50) < handleX(100))
    assert.equal(handleX(-10), handleX(0))
    assert.equal(handleX(180), handleX(100))
})

test('步骤条、仪表盘与状态灯板把状态色落到节点、弧段和灯点', () => {
    const stepSymbol = byId.get(COMPOSITE_WIDGET_CODES.stepBar)
    const accentCount = (config) => {
        const parts = resolveSymbolParts(stepSymbol, config).parts
        return {
            fills: parts.filter(part => part.fill === '#2f7cf6').length,
            strokes: parts.filter(part => part.stroke === '#2f7cf6').length
        }
    }
    // 顶部强调条始终存在，所以「全部未完成」仍有 1 个强调色填充；完成一步会同时点亮节点与连接箭头。
    assert.deepEqual(accentCount({ step1: false, step2: false, step3: false, step4: false }), { fills: 1, strokes: 0 })
    assert.deepEqual(accentCount({ step1: true, step2: true, step3: true, step4: true }), { fills: 8, strokes: 7 })
    assert.deepEqual(accentCount({}), { fills: 5, strokes: 4 })

    const gauge = byId.get(COMPOSITE_WIDGET_CODES.gaugeCard)
    const gaugeParts = resolveSymbolParts(gauge, { stateColor: '#e74c3c', textColor: '#112233' }).parts
    assert.ok(gaugeParts.some(part => part.stroke === '#e74c3c' && part.d.includes('A 62 62')))
    assert.ok(gaugeParts.some(part => part.fill === '#e74c3c'))
    assert.ok(gaugeParts.some(part => part.stroke === '#112233' && part.d.startsWith('M150 128')))
    const needle = (percent) => resolveSymbolParts(gauge, { percent })
        .parts.find(part => part.stroke !== 'none' && part.d?.startsWith('M150 128')).d
    assert.equal(needle(0), 'M150 128L100 128')
    assert.equal(needle(50), 'M150 128L150 78')
    assert.equal(needle(150), needle(100))
    assert.equal(needle(-20), needle(0))

    const board = byId.get(COMPOSITE_WIDGET_CODES.statusBoard)
    const boardParts = resolveSymbolParts(board, { stateColor6: '#123456' }).parts
    assert.ok(boardParts.some(part => part.fill === '#123456'))
    assert.ok(boardParts.some(part => part.text === '故障' && part.fill === '#123456'))
})

test('趋势卡片与告警列表保留系列色和四级颜色映射', () => {
    const trend = byId.get(COMPOSITE_WIDGET_CODES.trendCard)
    const trendParts = resolveSymbolParts(trend, { seriesColor: '#18a058' }).parts
    assert.equal(trendParts.filter(part => part.stroke === '#18a058').length, 1)
    assert.equal(trendParts.filter(part => part.fill === '#18a058').length, 3)
    assert.ok(trendParts.some(part => part.text === '0.72 MPa'))

    const alarms = byId.get(COMPOSITE_WIDGET_CODES.alarmList)
    const alarmParts = resolveSymbolParts(alarms, {
        levelColor1: '#ff0001',
        levelColor2: '#ff0002',
        levelColor3: '#ff0003',
        levelColor4: '#ff0004'
    }).parts
    for (const color of ['#ff0001', '#ff0002', '#ff0003', '#ff0004']) {
        assert.ok(alarmParts.some(part => part.fill === color && part.d), `${color} 缺少级别色块`)
        assert.ok(alarmParts.some(part => part.fill === color && part.text), `${color} 缺少级别文字`)
    }
})

test('全部图元在默认值与覆盖值下不出现 NaN、Infinity 或 undefined', () => {
    for (const symbol of catalog) {
        for (const config of [{}, { background: '#fafafa', title: '示例' }]) {
            const result = resolveSymbolParts(symbol, config)
            assert.equal(result.failed, false)
            assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/)
        }
    }
})

// 文字宽度按「全角 1em、半角 0.56em」估算，足以发现挤压与越界这类布局回归。
const estimateWidth = (content, size) =>
    [...String(content)].reduce((sum, char) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? 1 : 0.56) * size, 0)
const textBox = (part) => {
    const size = part.fontSize ?? 12
    const width = estimateWidth(part.text, size)
    return { left: part.x - width / 2, right: part.x + width / 2, top: part.y - size, bottom: part.y + size * 0.2, size }
}
// 图标底板：模板里尺寸不小于 24 的浅蓝圆角方块；小徽标允许文字压在上面。
const iconTiles = (symbol) =>
    [...symbol.template.source.matchAll(/<rect x="(\d+(?:\.\d+)?)" y="(\d+(?:\.\d+)?)" width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"(?: rx="(\d+(?:\.\d+)?)")? fill="#eef5ff"/g)]
        .map((match) => ({
            left: Number(match[1]),
            top: Number(match[2]),
            right: Number(match[1]) + Number(match[3]),
            bottom: Number(match[2]) + Number(match[4]),
            width: Number(match[3]),
            height: Number(match[4])
        }))
        .filter((tile) => tile.width >= 24 && tile.height >= 24)

test('默认布局不留文字越界、文字互压或文字压住图标底板', () => {
    for (const symbol of catalog) {
        const { parts } = resolveSymbolParts(symbol, {})
        const texts = parts.filter((part) => part.text !== undefined)
        const tiles = iconTiles(symbol)
        for (const part of texts) {
            const box = textBox(part)
            assert.ok(box.left >= 4 && box.right <= symbol.width - 4, `${symbol.id} 文字越界：${part.text}`)
            for (const tile of tiles) {
                const vertical = box.bottom > tile.top && box.top < tile.bottom
                const horizontal = box.left < tile.right && tile.left < box.right
                assert.equal(vertical && horizontal, false, `${symbol.id} 文字压住图标：${part.text}`)
            }
        }
        for (let i = 0; i < texts.length; i++) {
            for (let j = i + 1; j < texts.length; j++) {
                const a = textBox(texts[i])
                const b = textBox(texts[j])
                const vertical = Math.abs(texts[i].y - texts[j].y) < ((a.size + b.size) / 2) * 0.92
                const horizontal = a.left < b.right - 1 && b.left < a.right - 1
                assert.equal(vertical && horizontal, false, `${symbol.id} 文字重叠：${texts[i].text} / ${texts[j].text}`)
            }
        }
    }
})
