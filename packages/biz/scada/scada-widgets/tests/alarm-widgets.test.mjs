import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { ALARM_WIDGET_CODES, ALARM_WIDGETS_PLUGIN } from '../frontend/plugins/alarm-widgets/index.mjs'
import { assertTextLayout, boxOf, centerOf } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = ALARM_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const result = resolveSymbolParts(byId.get(code), config)
    assert.equal(result.failed, false, `${code} 模板求值失败`)
    return result.parts
}

/** 四级默认色，与 index.mjs 的常量一一对应。 */
const EMERGENCY = '#e74c3c'
const MAJOR = '#e6a23c'
const MINOR = '#e9c46a'
const NOTICE = '#2f7cf6'
const LEVELS = [EMERGENCY, MAJOR, MINOR, NOTICE]
const ACCENT = '#2f7cf6'

test('14 个报警图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(ALARM_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(ALARM_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(ALARM_WIDGET_CODES).sort(), ALARM_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of ALARM_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '报警')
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
    const bar = byId.get(ALARM_WIDGET_CODES.bar)
    const changed = resolveSymbolParts(bar, { message: '液位低于下限', levelColor: '#18a058' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '液位低于下限'))
    assert.ok(changed.parts.some(part => part.fill === '#18a058'))
    assert.equal(resolveSymbolParts(bar, {}).parts.some(part => part.text === '液位低于下限'), false)
    assert.ok(bar.parts.some(part => part.text === '2# 泵出口压力越上限'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(ALARM_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(ALARM_WIDGET_CODES.bar, { message: '示例越限' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(ALARM_WIDGET_CODES.bar, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例越限</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(ALARM_WIDGET_CODES.bar, 'idle', catalog), /viewBox="0 0 400 36"/)
        assert.match(exportSymbolSvg(ALARM_WIDGET_CODES.table, 'idle', catalog), /viewBox="0 0 400 180"/)
        assert.match(exportSymbolSvg(ALARM_WIDGET_CODES.levelLight, 'idle', catalog), /viewBox="0 0 132 200"/)
        assert.match(exportSymbolSvg(ALARM_WIDGET_CODES.timeline, 'idle', catalog), /viewBox="0 0 320 200"/)
    } finally {
        unregisterPlugin(ALARM_WIDGETS_PLUGIN.id)
    }
})

test('等级灯柱按 level 逐级点亮，越界值夹在 0…4', () => {
    const lit = (level) => partsOf(ALARM_WIDGET_CODES.levelLight, { level }).filter(part => LEVELS.includes(part.fill))
    for (let level = 0; level <= 4; level++) {
        const lamps = lit(level)
        assert.equal(lamps.length, level, `level=${level} 点亮的灯数不对`)
        // 亮的必须是前 level 段，颜色顺序不能乱。
        assert.deepEqual(lamps.map(part => part.fill), LEVELS.slice(0, level))
        // 四段都在图上（未点亮的是浅灰），灯柱高度恒定。
        if (level < 4) {
            const gray = partsOf(ALARM_WIDGET_CODES.levelLight, { level }).filter(part => part.fill === '#eef0f3')
            assert.equal(gray.length, 4 - level, `level=${level} 熄灯段数不对`)
        }
    }
    assert.equal(lit(-5).length, 0, '负档应全灭')
    assert.equal(lit(99).length, 4, '超档应全亮')
})

test('时段趋势六根柱随数值伸缩，0 归零、100 打满、越界夹取', () => {
    const bars = (config) => partsOf(ALARM_WIDGET_CODES.trend, config)
        .filter(part => part.fill === ACCENT)
        .map(part => boxOf(part))
        .sort((a, b) => a.minX - b.minX)
    const allAt = (value) => bars(Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`v${index + 1}`, value])))
    const zero = allAt(0)
    const full = allAt(100)
    assert.equal(zero.length, 6)
    assert.equal(full.length, 6)
    for (let index = 0; index < 6; index++) {
        assert.ok(Math.abs(full[index].maxY - full[index].minY - 90) < 0.01, `满值柱高应为 90：${full[index].maxY - full[index].minY}`)
        assert.ok(Math.abs(zero[index].maxY - zero[index].minY) < 0.01, `0 值柱高应归零：${zero[index].maxY - zero[index].minY}`)
    }
    // 柱子共用基线：底边对齐、宽度固定、左端等距。
    for (let index = 0; index < 6; index++) {
        assert.ok(Math.abs(zero[index].maxY - 140) < 0.01)
        assert.ok(Math.abs(full[index].maxY - 140) < 0.01, '柱底不应对齐到基线')
        assert.ok(Math.abs(full[index].maxX - full[index].minX - 26) < 0.01)
    }
    for (let index = 1; index < 6; index++) {
        assert.ok(Math.abs(full[index].minX - full[index - 1].minX - 52) < 0.01, '柱间距应等距')
    }
    // 越界夹取：超过 100 不能顶出绘图区，负数不能翻到基线下面。
    const over = allAt(150)
    const under = allAt(-20)
    for (let index = 0; index < 6; index++) {
        assert.ok(Math.abs(over[index].maxY - over[index].minY - 90) < 0.01, `150 应夹到满格：${over[index].maxY - over[index].minY}`)
        assert.ok(Math.abs(over[index].minY - 50) < 0.01, '满格柱顶应停在绘图区上沿')
        assert.ok(Math.abs(under[index].maxY - under[index].minY) < 0.01, `负数应夹到零：${under[index].maxY - under[index].minY}`)
    }
    // 单根抬升只影响自己那段。
    const spike = bars({ v1: 0, v2: 0, v3: 100, v4: 0, v5: 0, v6: 0 })
    assert.ok(spike[2].maxY - spike[2].minY > 89)
    assert.ok(Math.abs(spike[1].maxY - spike[1].minY) < 0.01)
})

test('报警表格的状态色按文案切换：未确认 / 已确认 / 已恢复三色互斥', () => {
    const states = (config) => partsOf(ALARM_WIDGET_CODES.table, config)
        .filter(part => ['未确认', '已确认', '已恢复'].includes(part.text))
        .map(part => [part.text, part.fill])
    const defaults = states({})
    assert.deepEqual(defaults, [['未确认', EMERGENCY], ['已确认', ACCENT], ['未确认', EMERGENCY], ['已恢复', '#18a058']])
    // 全改成已确认 → 四行都变强调色，红色与绿色都不再出现。
    const allAck = states({ state1: '已确认', state2: '已确认', state3: '已确认', state4: '已确认' })
    assert.deepEqual(allAck.map(item => item[1]), [ACCENT, ACCENT, ACCENT, ACCENT])
    // 自定义未确认色同步生效。
    const custom = states({ levelColor: '#8e44ad' })
    assert.equal(custom[0][1], '#8e44ad')
})

test('报警列表与时间线的四级色各占一段，统计格数字用各自等级色', () => {
    const dots = partsOf(ALARM_WIDGET_CODES.list).filter(part => LEVELS.includes(part.fill))
    assert.deepEqual(dots.map(part => part.fill), LEVELS)
    // 四行文字与四条时间都在。
    const texts = partsOf(ALARM_WIDGET_CODES.list).filter(part => part.text !== undefined).map(part => part.text)
    for (const item of ['出口压力越上限', '液位低于下限', '加药泵未反馈', '通讯短时中断']) assert.ok(texts.includes(item))
    for (const time of ['10:05', '09:48', '09:12', '08:57']) assert.ok(texts.includes(time))

    const timelineDots = partsOf(ALARM_WIDGET_CODES.timeline).filter(part => LEVELS.includes(part.fill))
    assert.deepEqual(timelineDots.map(part => part.fill), LEVELS)
    // 四枚节点必须落在同一条竖轴上。
    const xs = timelineDots.map(part => centerOf(part).x)
    for (const x of xs) assert.ok(Math.abs(x - 36) < 0.01, `时间线节点偏离竖轴：${x}`)
    const ys = timelineDots.map(part => centerOf(part).y)
    assert.deepEqual(ys, ys.slice().sort((a, b) => a - b), '时间线节点应从下到上按顺序排列')

    const counters = partsOf(ALARM_WIDGET_CODES.stats).filter(part => LEVELS.includes(part.fill))
    assert.deepEqual(counters.map(part => [part.text, part.fill]), [
        ['2', EMERGENCY], ['5', MAJOR], ['8', MINOR], ['3', NOTICE]
    ])
})

test('报警铃角标随未读数变化，联锁卡左右两栏宽度相等', () => {
    const badge = (count) => partsOf(ALARM_WIDGET_CODES.bell, { count }).find(part => part.text === String(count))
    assert.ok(badge(3))
    assert.ok(badge(99), '两位数未读数也要能画出来')
    assert.equal(partsOf(ALARM_WIDGET_CODES.bell, {}).some(part => part.text === '报警'), true)

    const panels = partsOf(ALARM_WIDGET_CODES.linkage).filter(part => ['#fdf3f3', '#eef7f0'].includes(part.fill)).map(boxOf)
    assert.equal(panels.length, 2, '联锁卡应有两块底色')
    assert.ok(Math.abs((panels[0].maxX - panels[0].minX) - (panels[1].maxX - panels[1].minX)) < 0.01, '左右两栏不等宽')
    assert.ok(panels[0].maxX < panels[1].minX, '两栏应从左到右排列且不重叠')
})

test('默认布局不留文字越界或文字互压', () => {
    for (const symbol of catalog) assertTextLayout(assert, symbol, partsOf(symbol.id))
    // 数值参数取两端后仍然不越界。
    for (const symbol of catalog) {
        for (const value of [0, 100]) {
            const config = {}
            for (const item of symbol.properties) if (item.kind === 'number') config[item.key] = value
            assertTextLayout(assert, symbol, partsOf(symbol.id, config))
        }
    }
})
