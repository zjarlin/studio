import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { NAV_WIDGET_CODES, NAV_WIDGETS_PLUGIN } from '../frontend/plugins/nav-widgets/index.mjs'

const catalog = NAV_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('14 个导航图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(NAV_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(NAV_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(NAV_WIDGET_CODES).sort(), NAV_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of NAV_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '导航')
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
    const sidebar = byId.get(NAV_WIDGET_CODES.sidebar)
    const changed = resolveSymbolParts(sidebar, { title: '示例站点', accentColor: '#123456' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '示例站点'))
    assert.ok(changed.parts.some(part => part.fill === '#123456'))
    // 定义本身与另一实例都不被污染。
    assert.ok(resolveSymbolParts(sidebar, {}).parts.some(part => part.text === '示例导航'))
    assert.ok(sidebar.parts.some(part => part.text === '示例导航'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(NAV_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(NAV_WIDGET_CODES.topMenu, { title: '示例水务' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(NAV_WIDGET_CODES.topMenu, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例水务</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(NAV_WIDGET_CODES.sidebar, 'idle', catalog), /viewBox="0 0 200 280"/)
        assert.match(exportSymbolSvg(NAV_WIDGET_CODES.iconRail, 'idle', catalog), /viewBox="0 0 72 280"/)
    } finally {
        unregisterPlugin(NAV_WIDGETS_PLUGIN.id)
    }
})

// 当前项高亮底固定用 #eef4ff：按填充色找出唯一一块，并断言它包住了对应行的文字。
const hlBoxes = (parts) =>
    parts.filter(part => part.fill === '#eef4ff' && part.text === undefined).map(part => pathBox(part.d))

test('导航当前项高亮只出现一处，且跟着序号移动', () => {
    // 每个「序号型」图元：给定序号 → 唯一高亮块，且纵向位置随序号递增。
    const cases = [
        [NAV_WIDGET_CODES.sidebar, 1, 5],
        [NAV_WIDGET_CODES.dropdown, 1, 4],
        [NAV_WIDGET_CODES.tree, 1, 3],
        [NAV_WIDGET_CODES.anchor, 1, 5]
    ]
    for (const [code, from, to] of cases) {
        const symbol = byId.get(code)
        const tops = []
        for (let index = from; index <= to; index++) {
            const result = resolveSymbolParts(symbol, { active: index, current: index, selected: index })
            assert.equal(result.failed, false)
            const boxes = hlBoxes(result.parts)
            assert.equal(boxes.length, 1, `${code} 序号 ${index} 应只有一块高亮，实际 ${boxes.length}`)
            tops.push(boxes[0].minY)
        }
        for (let i = 1; i < tops.length; i++) {
            assert.ok(tops[i] > tops[i - 1], `${code} 高亮未随序号下移：${tops.join(',')}`)
        }
    }
})

test('高亮底与文字行对齐：不压到相邻行', () => {
    for (const [code, key] of [
        [NAV_WIDGET_CODES.sidebar, 'active'],
        [NAV_WIDGET_CODES.dropdown, 'selected'],
        [NAV_WIDGET_CODES.tree, 'current'],
        [NAV_WIDGET_CODES.anchor, 'active']
    ]) {
        const symbol = byId.get(code)
        const { parts } = resolveSymbolParts(symbol, { [key]: 2 })
        const [box] = hlBoxes(parts)
        const rows = parts
            .filter(part => part.text !== undefined)
            .map(part => ({ y: part.y, size: part.fontSize ?? 12 }))
            .filter(row => row.y > box.minY - 40 && row.y < box.maxY + 40)
        // 高亮块内部（上下各留半个字高）必须恰好只包住一行文字。
        const inside = rows.filter(row => row.y - row.size * 0.8 >= box.minY - 0.5 && row.y <= box.maxY + 0.5)
        assert.equal(inside.length, 1, `${code} 高亮块包住了 ${inside.length} 行文字`)
    }
})

test('步骤导航：已完成对勾、当前实心、未开始空心，序号不重叠', () => {
    const steps = byId.get(NAV_WIDGET_CODES.steps)
    const filled = (parts) => parts.filter(part => part.fill === '#2f7cf6' && part.stroke === '#2f7cf6')
    for (const [current, reached] of [[1, 1], [3, 3], [4, 4]]) {
        const result = resolveSymbolParts(steps, { current })
        assert.equal(result.failed, false)
        assert.equal(filled(result.parts).length, reached, `当前步骤 ${current} 的实心圆数量不对`)
        // 已完成的圆里不能残留数字：对勾路径以 M 开头并在白描边下。
        const ticks = result.parts.filter(part => part.stroke === '#ffffff' && part.strokeWidth === 2)
        assert.equal(ticks.length, current - 1, `当前步骤 ${current} 的对勾数量不对`)
        const numbers = result.parts.filter(part => part.text !== undefined && /^[1-4]$/.test(part.text))
        assert.equal(numbers.length, 4 - current + 1, `当前步骤 ${current} 的序号数量不对`)
    }
})

test('分页与标签页跟随页码/页签序号，上下页文字不压箭头', () => {
    const pager = byId.get(NAV_WIDGET_CODES.pagination)
    for (const page of [1, 3, 5]) {
        const { parts } = resolveSymbolParts(pager, { page })
        const active = parts.filter(part => part.fill === '#2f7cf6')
        assert.equal(active.length, 1, `页码 ${page} 应只有一个选中块`)
        const box = pathBox(active[0].d)
        // 选中块必须横向居中在页码文字上（同 x 才算对齐）。
        const text = parts.find(part => part.text === String(page) && part.fontSize === 10)
        assert.ok(text, `页码 ${page} 的文字缺失`)
        assert.ok(Math.abs((box.minX + box.maxX) / 2 - text.x) < 0.001, `页码 ${page} 高亮与文字未对齐`)
    }
    // 上一页/下一页：箭头与文字分列按钮两侧，不重叠。
    const { parts } = resolveSymbolParts(pager, {})
    const prevText = parts.find(part => part.text === '上一页')
    const nextText = parts.find(part => part.text === '下一页')
    assert.equal(prevText.y, 24)
    assert.ok(prevText.x >= 34, `上一页文字太靠左：${prevText.x}`)
    assert.ok(nextText.x <= 276, `下一页文字太靠右：${nextText.x}`)

    const tabs = byId.get(NAV_WIDGET_CODES.tabGroup)
    for (const active of [1, 2, 3, 4]) {
        const result = resolveSymbolParts(tabs, { active })
        const underline = result.parts.filter(part => part.fill === '#2f7cf6' && part.text === undefined)
        assert.equal(underline.length, 1, `页签 ${active} 应只有一条下划线`)
        const box = pathBox(underline[0].d)
        const text = result.parts.find(part => part.fontSize === 11 && part.fill === '#2f7cf6')
        assert.ok(text && Math.abs((box.minX + box.maxX) / 2 - text.x) < 0.001, `页签 ${active} 下划线未对齐文字`)
    }
})

test('图标导轨与锚点索引用左侧竖条标记当前项，且竖条不越界', () => {
    for (const [code, key, count] of [
        [NAV_WIDGET_CODES.iconRail, 'active', 5],
        [NAV_WIDGET_CODES.anchor, 'active', 5]
    ]) {
        const symbol = byId.get(code)
        for (let index = 1; index <= count; index++) {
            const { parts } = resolveSymbolParts(symbol, { [key]: index })
            const marker = parts.filter(part => part.fill === '#2f7cf6' && part.stroke === 'none').map(part => pathBox(part.d))
            // 竖条：宽 3（高度 24/28）；圆点是直径 8 的正圆。按宽度把两者分开。
            const bars = marker.filter(box => box.maxX - box.minX <= 3.5)
            const dots = marker.filter(box => box.maxX - box.minX > 6.5 && box.maxX - box.minX < 9.5)
            assert.equal(bars.length, 1, `${code} 序号 ${index} 的当前标记数量不对`)
            assert.equal(dots.length, 1, `${code} 序号 ${index} 的当前圆点数量不对`)
            assert.ok(bars[0].minX >= 0.5 && bars[0].maxX <= symbol.width - 0.5)
            assert.ok(bars[0].minY >= 0 && bars[0].maxY <= symbol.height)
            // 竖条必须与同一行的圆点纵向居中：写死 y 会让竖条留在第一项上。
            const barCenter = (bars[0].minY + bars[0].maxY) / 2
            const dotCenter = (dots[0].minY + dots[0].maxY) / 2
            assert.ok(Math.abs(barCenter - dotCenter) < 0.001, `${code} 序号 ${index} 的竖条没有跟随圆点：${barCenter} / ${dotCenter}`)
        }
    }
})

// parts 里的矩形/圆会被规范化成 path 的 d，这里按命令走一遍取包围盒；
// 直接抓所有数字会把圆弧的 large-arc/sweep 标志位（0/1）也算进坐标。
const pathBox = (d) => {
    const tokens = String(d).match(/[MLHVACSQZmlhvacsqz]|-?\d*\.?\d+/g) ?? []
    let x = 0
    let y = 0
    let command = ''
    const xs = []
    const ys = []
    const record = () => {
        xs.push(x)
        ys.push(y)
    }
    let i = 0
    const next = () => Number(tokens[i++])
    while (i < tokens.length) {
        if (/^[A-Za-z]$/.test(tokens[i])) command = tokens[i++]
        switch (command.toUpperCase()) {
            case 'M':
            case 'L':
            case 'T':
                x = next(); y = next(); record()
                break
            case 'H':
                x = next(); record()
                break
            case 'V':
                y = next(); record()
                break
            case 'A':
                next(); next(); next(); next(); next(); x = next(); y = next(); record()
                break
            case 'C':
                next(); next(); next(); next(); x = next(); y = next(); record()
                break
            case 'S':
            case 'Q':
                next(); next(); x = next(); y = next(); record()
                break
            case 'Z':
                break
            default:
                i++
        }
    }
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

// 文字宽度按「全角 1em、半角 0.56em」估算，足以发现挤压与越界这类布局回归。
const estimateWidth = (content, size) =>
    [...String(content)].reduce((sum, char) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? 1 : 0.56) * size, 0)
const textBox = (part) => {
    const size = part.fontSize ?? 12
    const width = estimateWidth(part.text, size)
    return { left: part.x - width / 2, right: part.x + width / 2, top: part.y - size, bottom: part.y + size * 0.2, size }
}

test('默认布局不留文字越界或文字互压', () => {
    for (const symbol of catalog) {
        const { parts } = resolveSymbolParts(symbol, {})
        for (const part of textBoxes(parts)) {
            assert.ok(part.left >= 4 && part.right <= symbol.width - 4, `${symbol.id} 文字越界：${part.text}`)
        }
        const texts = textBoxes(parts)
        for (let i = 0; i < texts.length; i++) {
            for (let j = i + 1; j < texts.length; j++) {
                const vertical = Math.abs(texts[i].y - texts[j].y) < ((texts[i].size + texts[j].size) / 2) * 0.92
                const horizontal = texts[i].left < texts[j].right - 1 && texts[j].left < texts[i].right - 1
                assert.equal(vertical && horizontal, false, `${symbol.id} 文字重叠：${texts[i].text} / ${texts[j].text}`)
            }
        }
    }
})

function textBoxes(parts) {
    return parts
        .filter(part => part.text !== undefined)
        .map(part => ({ ...textBox(part), text: part.text, y: part.y }))
}
