import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { POPUP_WIDGET_CODES, POPUP_WIDGETS_PLUGIN } from '../frontend/plugins/popup-widgets/index.mjs'
import { assertTextLayout, boxOf, pathBox } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = POPUP_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const result = resolveSymbolParts(byId.get(code), config)
    assert.equal(result.failed, false, `${code} 模板求值失败`)
    return result.parts
}

const ACCENT = '#2f7cf6'
/** 高亮底块：左侧抽屉与右键菜单都用这一档浅蓝，用来区分「当前项」。 */
const HILITE = '#eef4ff'
/** 遮罩层唯一允许的半透明色：属性白名单没有 fill-opacity，只能靠 rgba 值本身。 */
const MASK = 'rgba(15,23,42,0.42)'

test('14 个弹窗图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(POPUP_WIDGETS_PLUGIN.symbols.length, 14)
    assert.equal(new Set(POPUP_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 14)
    assert.deepEqual(Object.values(POPUP_WIDGET_CODES).sort(), POPUP_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of POPUP_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '弹窗')
        assert.deepEqual(symbol.ports, [])
        assert.ok(symbol.parts.length > 0)
        assert.ok(symbol.width > 0 && symbol.height > 0)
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
    const confirm = byId.get(POPUP_WIDGET_CODES.confirm)
    const changed = resolveSymbolParts(confirm, { title: '示例二次确认', message: '确认要停用 2# 示例设备吗？' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '示例二次确认'))
    assert.ok(changed.parts.some(part => part.text === '确认要停用 2# 示例设备吗？'))
    // 单实例覆盖不能回写定义，也不能泄漏到下一次默认求值。
    assert.equal(resolveSymbolParts(confirm, {}).parts.some(part => part.text === '示例二次确认'), false)
    assert.ok(confirm.parts.some(part => part.text === '操作确认'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(POPUP_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(POPUP_WIDGET_CODES.confirm, { title: '示例确认' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(POPUP_WIDGET_CODES.confirm, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />示例确认</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(POPUP_WIDGET_CODES.confirm, 'idle', catalog), /viewBox="0 0 320 200"/)
        assert.match(exportSymbolSvg(POPUP_WIDGET_CODES.form, 'idle', catalog), /viewBox="0 0 380 300"/)
        assert.match(exportSymbolSvg(POPUP_WIDGET_CODES.drawer, 'idle', catalog), /viewBox="0 0 360 400"/)
        assert.match(exportSymbolSvg(POPUP_WIDGET_CODES.mask, 'idle', catalog), /viewBox="0 0 400 240"/)
    } finally {
        unregisterPlugin(POPUP_WIDGETS_PLUGIN.id)
    }
})

test('步骤弹窗按当前步数点亮实底圆，未走到的步骤只留描边', () => {
    // 实底圆是半径 11 的强调色圆（规范化成两条 A11 11 弧），描边圆则是 background 填充。
    const solid = parts => parts.filter(part => part.fill === ACCENT && String(part.d).includes('A11 11'))
    const outlined = parts => parts.filter(part => part.fill === '#ffffff' && String(part.d).includes('A11 11'))
    for (const current of [1, 2, 3]) {
        const parts = partsOf(POPUP_WIDGET_CODES.step, { current })
        assert.equal(solid(parts).length, current, `current=${current} 的实底圆数量不对`)
        assert.equal(outlined(parts).length, 3 - current, `current=${current} 的描边圆数量不对`)
        // 点亮的圆从左往右，不跳步。
        const xs = solid(parts).map(part => boxOf(part).minX)
        assert.deepEqual(xs, xs.slice().sort((a, b) => a - b), `current=${current} 点亮顺序不是从左到右`)
    }
    // 越界的当前步按两端处理：0 与 100 都不会画出第 4 个圆或负圆。
    assert.equal(solid(partsOf(POPUP_WIDGET_CODES.step, { current: 0 })).length, 0)
    assert.equal(solid(partsOf(POPUP_WIDGET_CODES.step, { current: 100 })).length, 3)
})

test('左侧抽屉只高亮当前菜单项，圆点颜色跟随 markerColor', () => {
    const items = ['设备总览', '参数设定', '趋势查询', '报警记录', '报表导出']
    for (let active = 1; active <= 5; active++) {
        const parts = partsOf(POPUP_WIDGET_CODES.leftDrawer, { active })
        const hilites = parts.filter(part => part.fill === HILITE)
        assert.equal(hilites.length, 1, `active=${active} 应恰好一块高亮底`)
        const box = boxOf(hilites[0])
        // 高亮块必须真的包住当前项文字（x 是文字中心），而不是错位到上下一行。
        const text = parts.find(part => part.text === items[active - 1])
        assert.ok(text, `active=${active} 找不到当前项文字`)
        assert.ok(box.minX < text.x && text.x < box.maxX, `active=${active} 高亮块横向没包住文字`)
        assert.ok(box.minY < text.y && text.y < box.maxY, `active=${active} 高亮块纵向没包住文字`)
        // 前景色也只有当前项换成强调色。
        const accented = parts.filter(part => part.text !== undefined && part.fill === ACCENT)
        assert.deepEqual(accented.map(part => part.text), [items[active - 1]])
        // 圆点：默认强调色一枚，改成别的颜色后原色不再出现。
        assert.equal(parts.filter(part => part.fill === ACCENT).length >= 1, true)
    }
    const marked = partsOf(POPUP_WIDGET_CODES.leftDrawer, { active: 3, markerColor: '#12b886' })
    assert.equal(marked.filter(part => part.fill === '#12b886').length, 1, 'markerColor 未生效')
    assert.equal(marked.filter(part => part.fill === ACCENT && part.text === undefined && String(part.d).includes('A4 4')).length, 0)
})

test('右键菜单只高亮当前命令，快捷键各自独立', () => {
    const keys = ['Ctrl+C', 'Ctrl+V', 'Ctrl+E', 'Ctrl+L', 'Del']
    for (let active = 1; active <= 5; active++) {
        const parts = partsOf(POPUP_WIDGET_CODES.contextMenu, { active })
        const hilites = parts.filter(part => part.fill === HILITE)
        assert.equal(hilites.length, 1, `active=${active} 应恰好一条高亮底`)
        const box = boxOf(hilites[0])
        const command = ['复制', '粘贴', '导出 SVG', '锁定图元', '删除'][active - 1]
        const text = parts.find(part => part.text === command)
        assert.ok(box.minX < text.x && text.x < box.maxX, `active=${active} 高亮条没对上行`)
        assert.ok(box.minY < text.y && text.y < box.maxY, `active=${active} 高亮条纵向没包住文字`)
        // 五条快捷键都在，且互不相同（防止某一行的 key 被复制到整列）。
        const shown = parts.filter(part => keys.includes(part.text)).map(part => part.text)
        assert.deepEqual(shown, keys, `active=${active} 快捷键列不完整`)
        // 高亮项的前景色是强调色，其余仍是主文字色。
        assert.deepEqual(parts.filter(part => part.text !== undefined && part.fill === ACCENT).map(part => part.text), [command])
    }
})

test('浮动小窗的进度条宽度按百分比换算并夹在 0…252', () => {
    // 只取高度 10 的那一条：主按钮同为强调色但高度 26，不能混进来。
    const bar = (percent) => {
        const progress = partsOf(POPUP_WIDGET_CODES.floatWindow, { percent })
            .filter(part => part.fill === ACCENT)
            .find(part => Math.abs(boxOf(part).maxY - boxOf(part).minY - 10) < 0.01)
        assert.ok(progress, `percent=${percent} 找不到进度条`)
        return pathBox(progress.d)
    }
    const widthOf = (percent) => {
        const box = bar(percent)
        return box.maxX - box.minX
    }
    assert.ok(Math.abs(widthOf(0)) < 0.01, '0% 应无进度')
    assert.ok(Math.abs(widthOf(50) - 126) < 0.01, `50% 应为半条：${widthOf(50)}`)
    assert.ok(Math.abs(widthOf(100) - 252) < 0.01, `100% 应铺满：${widthOf(100)}`)
    // 越界夹取：进度条不能顶出轨道，也不能出现负宽度。
    assert.ok(Math.abs(widthOf(150) - 252) < 0.01, `150% 应夹到满格：${widthOf(150)}`)
    assert.ok(Math.abs(widthOf(-20)) < 0.01, `-20% 应夹到零：${widthOf(-20)}`)
    // 左端固定在轨道起点，宽度只往右长。
    for (const percent of [0, 50, 100]) assert.ok(Math.abs(bar(percent).minX - 24) < 0.01)
})

test('加载遮罩是覆盖整幅的半透明层，底下页面骨架仍可见', () => {
    const parts = partsOf(POPUP_WIDGET_CODES.mask)
    const overlays = parts.filter(part => part.fill === MASK)
    assert.equal(overlays.length, 1, '遮罩层应恰好一块')
    const box = boxOf(overlays[0])
    assert.deepEqual([box.minX, box.minY, box.maxX, box.maxY], [0, 0, 400, 240], '遮罩没有覆盖整幅画面')
    // 半透明靠 rgba 值本身：改成不透明深色就再也看不见下面的骨架（负样本）。
    assert.match(MASK, /^rgba\(.+,[\d.]+\)$/)
    assert.ok(parts.some(part => part.fill === '#eef1f6'), '遮罩下面应还画着页面骨架')
    // 加载卡压在遮罩之上，且转圈弧是 300°（不是整圆，也不是一小段）。
    const card = parts.filter(part => part.fill === '#ffffff').map(boxOf).find(item => item.maxX - item.minX > 180 && item.maxY - item.minY > 80)
    assert.ok(card, '遮罩里应有一块居中加载卡')
    const spinner = parts.find(part => part.stroke === ACCENT && part.fill === 'none' && /A 15 15/.test(String(part.d)))
    assert.ok(spinner, '应有半径 15 的加载弧')
    assert.match(String(spinner.d), /A 15 15 0 1 1/, '300° 弧的 large-arc 必须是 1')
})

test('深色浮层（轻提示 / 气泡提示 / 气泡确认）都带指向触发点的尖角或白字', () => {
    const toast = partsOf(POPUP_WIDGET_CODES.toast)
    assert.equal(toast.filter(part => part.fill === '#303133').length, 1, '轻提示应是深色胶囊')
    assert.ok(toast.every(part => part.text === undefined || part.fill === '#ffffff'), '轻提示文字应统一白字')

    const tooltip = partsOf(POPUP_WIDGET_CODES.tooltip)
    const tipBody = tooltip.filter(part => part.fill === '#303133')
    assert.equal(tipBody.length, 2, '气泡提示 = 深色块 + 下尖角')
    const body = boxOf(tipBody[0])
    const tip = boxOf(tipBody[1])
    // 尖角接在深色块下沿，且横向落在块内（不能飘到块外）。
    assert.ok(Math.abs(tip.minY - body.maxY) < 1.01, '尖角没有贴住主体')
    assert.ok(tip.minX > body.minX && tip.maxX < body.maxX, '尖角超出主体宽度')

    const popconfirm = partsOf(POPUP_WIDGET_CODES.popconfirm)
    const triangle = popconfirm.find(part => part.fill === '#ffffff' && String(part.d).includes('Z') && boxOf(part).maxY > 100)
    assert.ok(triangle, '气泡确认应有下方尖角')
    assert.ok(boxOf(triangle).maxY <= 126, '尖角不能超出图元高度')
})

test('默认布局不留文字越界或文字互压', () => {
    for (const symbol of catalog) assertTextLayout(assert, symbol, partsOf(symbol.id))
    // 数值参数取两端（0 与 100）后仍然不越界：当前项、当前步、进度百分比都在极值处换布局。
    for (const symbol of catalog) {
        const config = {}
        for (const item of symbol.properties) if (item.kind === 'number') config[item.key] = 0
        assertTextLayout(assert, symbol, partsOf(symbol.id, config))
        const full = {}
        for (const item of symbol.properties) if (item.kind === 'number') full[item.key] = 100
        assertTextLayout(assert, symbol, partsOf(symbol.id, full))
    }
})
