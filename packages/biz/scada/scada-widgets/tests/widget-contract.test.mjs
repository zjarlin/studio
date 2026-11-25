import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { assertPaintResolved, assertTextLayout } from '../frontend/plugins/widget-test-kit.mjs'

// 模板图元跨族契约：所有家族共用一份判定，避免「某个族漏了夹取 / 漏了引号」靠肉眼看。
// 只读导入各族的插件清单，不注册、不写库。

const { INDICATOR_WIDGETS_PLUGIN } = await import('../frontend/plugins/indicator-widgets/index.mjs')
const { INPUT_WIDGETS_PLUGIN } = await import('../frontend/plugins/input-widgets/index.mjs')
const { BUTTON_WIDGETS_PLUGIN } = await import('../frontend/plugins/button-widgets/index.mjs')
const { NAV_WIDGETS_PLUGIN } = await import('../frontend/plugins/nav-widgets/index.mjs')
const { SWITCH_WIDGETS_PLUGIN } = await import('../frontend/plugins/switch-widgets/index.mjs')
const { GAUGE_WIDGETS_PLUGIN } = await import('../frontend/plugins/gauge-widgets/index.mjs')
const { CHART_WIDGETS_PLUGIN } = await import('../frontend/plugins/chart-widgets/index.mjs')
const { POPUP_WIDGETS_PLUGIN } = await import('../frontend/plugins/popup-widgets/index.mjs')
const { ALARM_WIDGETS_PLUGIN } = await import('../frontend/plugins/alarm-widgets/index.mjs')
const { CONTROL_WIDGETS_PLUGIN } = await import('../frontend/plugins/control-widgets/index.mjs')
const { COMPOSITE_WIDGETS_PLUGIN } = await import('../frontend/plugins/composite-widgets/index.mjs')

const FAMILIES = [
    INDICATOR_WIDGETS_PLUGIN,
    INPUT_WIDGETS_PLUGIN,
    BUTTON_WIDGETS_PLUGIN,
    NAV_WIDGETS_PLUGIN,
    SWITCH_WIDGETS_PLUGIN,
    GAUGE_WIDGETS_PLUGIN,
    CHART_WIDGETS_PLUGIN,
    POPUP_WIDGETS_PLUGIN,
    ALARM_WIDGETS_PLUGIN,
    CONTROL_WIDGETS_PLUGIN,
    COMPOSITE_WIDGETS_PLUGIN
]

// 三档数值：0 与 100 覆盖「序号/百分比」的两端，-30 覆盖负数下限。
// 字符串参数取短值（两字），既能触发文字布局也不能把长文本塞进窄图元。
const CONFIGS = [{}, { __zero: 0 }, { __hundred: 100 }, { __negative: -30 }]

/** 按上图元声明生成一份「所有数值参数都取同一个值」的配置。 */
const configFor = (symbol, variant) => {
    const config = {}
    for (const item of symbol.properties) {
        if (variant.__zero !== undefined && item.kind === 'number') config[item.key] = variant.__zero
        if (variant.__hundred !== undefined && item.kind === 'number') config[item.key] = variant.__hundred
        if (variant.__negative !== undefined && item.kind === 'number') config[item.key] = variant.__negative
    }
    return config
}

test('所有家族的图元都有唯一编码、参数与模板参数一一对应', () => {
    const seen = new Map()
    for (const plugin of FAMILIES) {
        assert.ok(plugin.id, '插件缺少 id')
        for (const symbol of plugin.symbols) {
            assert.ok(!seen.has(symbol.id), `编码冲突：${symbol.id} 同时出现在 ${seen.get(symbol.id)} 与 ${plugin.id}`)
            seen.set(symbol.id, plugin.id)
            assert.ok(symbol.width > 0 && symbol.height > 0, `${symbol.id} 尺寸必须为正数`)
            assert.ok(Array.isArray(symbol.parts) && symbol.parts.length > 0, `${symbol.id} 必须有静态 parts`)
            assert.equal(symbol.template.parameters.length, symbol.properties.length, `${symbol.id} 模板参数与属性数量不一致`)
            const ids = symbol.parts.map(part => part.id)
            assert.equal(new Set(ids).size, ids.length, `${symbol.id} parts 的 id 不唯一`)
        }
    }
    assert.ok(seen.size > 150, `图元总数异常偏少：${seen.size}`)
})

test('所有家族在任何数值档位下都不产生 NaN / Infinity / undefined', () => {
    for (const plugin of FAMILIES) {
        for (const symbol of plugin.symbols) {
            for (const variant of CONFIGS) {
                const config = configFor(symbol, variant)
                const resolved = resolveSymbolParts(symbol, config)
                assert.equal(resolved.failed, false, `${symbol.id} 求值失败：${JSON.stringify(config)}`)
                assert.doesNotMatch(
                    JSON.stringify(resolved.parts),
                    /NaN|Infinity|undefined/,
                    `${symbol.id} 在 ${JSON.stringify(config)} 下出现非法数值`
                )
            }
        }
    }
})

test('所有家族的颜色都必须是已解析的真实颜色，不能残留参数名', () => {
    for (const plugin of FAMILIES) {
        for (const symbol of plugin.symbols) {
            for (const variant of CONFIGS) {
                const config = configFor(symbol, variant)
                const where = Object.keys(config).length ? JSON.stringify(config) : '默认值'
                assertPaintResolved(assert, symbol, resolveSymbolParts(symbol, config).parts, where)
            }
        }
    }
})

test('所有家族的默认外观文字不越界、不互压', () => {
    for (const plugin of FAMILIES) {
        for (const symbol of plugin.symbols) {
            const resolved = resolveSymbolParts(symbol, {})
            assert.equal(resolved.failed, false, `${symbol.id} 默认求值失败`)
            assertTextLayout(assert, symbol, resolved.parts)
        }
    }
})
