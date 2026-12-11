import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { CONTROL_WIDGET_CODES, CONTROL_WIDGETS_PLUGIN } from '../frontend/plugins/control-widgets/index.mjs'

const catalog = CONTROL_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const CATEGORIES = new Set(['按钮', '开关·旋钮', '指示灯', '仪表·数值', '趋势·图表', '报警', '弹窗', '导航'])

test('14 个基础控件编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(CONTROL_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(CONTROL_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(CONTROL_WIDGET_CODES).sort(), CONTROL_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of CONTROL_WIDGETS_PLUGIN.symbols) {
        assert.ok(CATEGORIES.has(symbol.category), `${symbol.id} 分类异常：${symbol.category}`)
        assert.equal(symbol.ports.length, 0)
        assert.ok(symbol.parts.length > 0)
        assert.equal(symbol.template.parameters.length, symbol.properties.length)
        assert.equal(new Set(symbol.properties.map(item => item.key)).size, symbol.properties.length)
    }
})

test('默认模板与静态预览一致，配置覆盖不污染另一实例或定义', () => {
    for (const symbol of catalog) {
        const resolved = resolveSymbolParts(symbol, {})
        assert.equal(resolved.failed, false)
        assert.deepEqual(resolved.parts, symbol.parts)
    }
    const button = byId.get(CONTROL_WIDGET_CODES.primaryButton)
    const changed = resolveSymbolParts(button, { accentColor: '#123456', label: '示例' })
    assert.equal(changed.failed, false)
    assert.equal(changed.parts[0].fill, '#123456')
    assert.ok(changed.parts.some(part => part.text === '示例'))
    assert.equal(resolveSymbolParts(button, {}).parts[0].fill, '#2f7cf6')
    assert.equal(button.parts[0].fill, '#2f7cf6')
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(CONTROL_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(CONTROL_WIDGET_CODES.primaryButton, { label: '示例按钮' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(CONTROL_WIDGET_CODES.primaryButton, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例按钮</)
        assert.doesNotMatch(svg, /undefined/)
        assert.match(exportSymbolSvg(CONTROL_WIDGET_CODES.primaryButton, 'idle', catalog), /viewBox="0 0 96 32"/)
        assert.match(exportSymbolSvg(CONTROL_WIDGET_CODES.dialog, 'idle', catalog), /viewBox="0 0 320 200"/)
    } finally {
        unregisterPlugin(CONTROL_WIDGETS_PLUGIN.id)
    }
})

test('开关手柄随状态移动，指示灯灭灯回落灰色，弹窗可隐藏', () => {
    const toggle = byId.get(CONTROL_WIDGET_CODES.toggleSwitch)
    for (const [switchOn, handle, pill, text] of [
        [false, 'M78 20A8 8', '#dcdfe6', '已停止'],
        [true, 'M108 20A8 8', '#2f7cf6', '运行中']
    ]) {
        const result = resolveSymbolParts(toggle, { switchOn })
        assert.equal(result.failed, false)
        assert.ok(result.parts.some(part => part.d?.startsWith(handle)))
        assert.ok(result.parts.some(part => part.fill === pill))
        assert.ok(result.parts.some(part => part.text === text))
    }

    const light = byId.get(CONTROL_WIDGET_CODES.indicatorLight)
    const on = resolveSymbolParts(light, {})
    const off = resolveSymbolParts(light, { lit: false })
    assert.ok(on.parts.some(part => part.fill === '#18a058'))
    assert.equal(off.parts.some(part => part.fill === '#18a058'), false)
    assert.ok(off.parts.some(part => part.fill === '#eef0f3'))

    const dialog = byId.get(CONTROL_WIDGET_CODES.dialog)
    assert.ok(resolveSymbolParts(dialog, {}).parts.length > 0)
    const hidden = resolveSymbolParts(dialog, { visible: false })
    assert.equal(hidden.failed, false)
    // 隐藏态只留一张不可见占位卡面：不能回退到可见的静态 parts，也不能有可见描边或填充。
    assert.equal(hidden.parts.length, 1)
    assert.equal(hidden.parts[0].fill, 'none')
    assert.equal(hidden.parts[0].stroke, 'none')
})

test('柱状图高度与报警级别色跟随参数，越界值不产生 NaN', () => {
    const bars = byId.get(CONTROL_WIDGET_CODES.barChart)
    const result = resolveSymbolParts(bars, { bar1: 10, bar5: -4 })
    assert.equal(result.failed, false)
    assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/)
    const heights = result.parts.filter(part => part.fill === '#2f7cf6' && part.d)
        .map(part => part.d)
    assert.equal(heights.length, 5)

    const badge = byId.get(CONTROL_WIDGET_CODES.alarmBadge)
    const red = resolveSymbolParts(badge, { levelColor: '#ff0001' })
    assert.ok(red.parts.some(part => part.fill === '#ff0001'))
    assert.ok(red.parts.some(part => part.text === '重要报警'))

    const banner = byId.get(CONTROL_WIDGET_CODES.alarmBanner)
    const bannerParts = resolveSymbolParts(banner, { levelColor: '#ff0002', action: '处理' }).parts
    assert.ok(bannerParts.some(part => part.fill === '#ff0002'))
    assert.ok(bannerParts.some(part => part.text === '处理' && part.fill === '#ff0002'))
})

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
        const texts = parts.filter((part) => part.text !== undefined)
        for (const part of texts) {
            const box = textBox(part)
            assert.ok(box.left >= 4 && box.right <= symbol.width - 4, `${symbol.id} 文字越界：${part.text}`)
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
