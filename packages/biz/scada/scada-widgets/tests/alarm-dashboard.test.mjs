import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { ALARM_DASHBOARD_PLUGIN } from '../frontend/plugins/alarm-dashboard/index.mjs'

const catalog = ALARM_DASHBOARD_PLUGIN.symbols.map(s => ({ ...s, code: s.id, signals: [] }))
test('默认模板与静态预览一致，实例覆盖不污染另一实例或定义', () => {
    for (const symbol of catalog) {
        assert.deepEqual(resolveSymbolParts(symbol, {}).parts, symbol.parts)
        assert.equal(resolveSymbolParts(symbol, {}).failed, false)
    }
    const card = catalog[0]
    const changed = resolveSymbolParts(card, { cardBackground: '#123456', cardCount: 99 })
    assert.equal(changed.failed, false)
    assert.equal(changed.parts[0].fill, '#123456')
    assert.equal(changed.parts[1].text, '99')
    assert.equal(resolveSymbolParts(card, {}).parts[0].fill, '#21a64a')
})
test('注册、归一化和 JSON 重载保留颜色，SVG 使用真实尺寸与转义后的颜色', () => {
    registerPlugins(ALARM_DASHBOARD_PLUGIN)
    try {
        const config = normalizeSymbolConfig('alarm-dashboard', { severeBackground: '#123456' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts('alarm-dashboard', 'idle', 'test', catalog, reloaded)
        assert.match(svg, /fill="#123456"/)
        assert.doesNotMatch(svg, /undefined/)
        assert.match(exportSymbolSvg('alarm-dashboard', 'idle', catalog), /viewBox="0 0 1000 480"/)
    } finally { unregisterPlugin(ALARM_DASHBOARD_PLUGIN.id) }
})
test('排名越界值夹取，零值和负值趋势不产生非法几何', () => {
    const ranking = resolveSymbolParts(catalog[2], { percent1: -10, percent2: 150 })
    assert.equal(ranking.failed, false)
    assert.ok(ranking.parts.some(p => p.text === '0%'))
    assert.ok(ranking.parts.some(p => p.text === '100%'))
    const trend = resolveSymbolParts(catalog[3], Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`day${i}`, -1])))
    assert.equal(trend.failed, false)
    assert.doesNotMatch(JSON.stringify(trend.parts), /NaN|Infinity/)
})
test('趋势按七天最大值缩放，最高柱保持在绘图区内', () => {
    for (const config of [{}, { day6: 10000 }]) {
        const result = resolveSymbolParts(catalog[3], config)
        assert.equal(result.failed, false)
        const tops = result.parts
            .filter(part => part.fill === '#409eff' && /^M[\d.]+ [\d.-]+H[\d.]+V146H[\d.]+Z$/.test(part.d ?? ''))
            .map(part => Number(part.d.match(/^M[\d.]+ ([\d.-]+)/)[1]))
        assert.equal(tops.length, 7)
        assert.equal(Math.min(...tops), 56)
        assert.ok(tops.every(top => top >= 56 && top <= 146))
    }
})
