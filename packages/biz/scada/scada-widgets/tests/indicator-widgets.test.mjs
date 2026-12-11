import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { INDICATOR_WIDGET_CODES, INDICATOR_WIDGETS_PLUGIN } from '../frontend/plugins/indicator-widgets/index.mjs'
import { assertTextLayout, centerOf } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = INDICATOR_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const resolved = resolveSymbolParts(byId.get(code), config)
    assert.equal(resolved.failed, false, `${code} 求值失败：${JSON.stringify(config)}`)
    return resolved.parts
}

// 灯珠是两笔：外层灯壳（fill 与 stroke 同为灯色）+ 内芯。
// 「点亮」的判据是「灯色同时进了某笔的 fill 与 stroke」，不是同色数两笔。
const litShells = (parts, fill) => parts.filter(part => part.fill === fill && part.stroke === fill).length
const fillCount = (parts, fill) => parts.filter(part => part.fill === fill).length

test('26 个指示灯图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(INDICATOR_WIDGETS_PLUGIN.symbols.length, 26)
    assert.equal(new Set(INDICATOR_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 26)
    assert.deepEqual(Object.values(INDICATOR_WIDGET_CODES).sort(), INDICATOR_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of INDICATOR_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '指示灯')
        assert.equal(symbol.ports.length, 0)
        assert.ok(symbol.parts.length > 0)
        assert.equal(symbol.template.parameters.length, symbol.properties.length)
        assert.equal(new Set(symbol.properties.map(item => item.key)).size, symbol.properties.length)
        assert.equal(new Set(symbol.properties.map(item => item.label)).size, symbol.properties.length)
    }
})

test('默认模板与静态预览一致，实例覆盖不污染另一实例或定义', () => {
    for (const symbol of catalog) {
        const resolved = resolveSymbolParts(symbol, {})
        assert.equal(resolved.failed, false)
        assert.deepEqual(resolved.parts, symbol.parts)
    }
    const round = byId.get(INDICATOR_WIDGET_CODES.round)
    const changed = resolveSymbolParts(round, { lit: false, lightColor: '#123456' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.fill === '#eef0f3'))
    assert.equal(resolveSymbolParts(round, {}).parts.some(part => part.fill === '#18a058'), true)
    assert.equal(round.parts.some(part => part.fill === '#18a058'), true)
    assert.equal(round.parts.some(part => part.fill === '#123456'), false, '实例覆盖不能写回定义')
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(INDICATOR_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(INDICATOR_WIDGET_CODES.tower, { red: true })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(INDICATOR_WIDGET_CODES.tower, 'idle', 'test', catalog, reloaded)
        assert.match(svg, /stroke="#e74c3c"/)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(INDICATOR_WIDGET_CODES.round, 'idle', catalog), /viewBox="0 0 72 72"/)
        assert.match(exportSymbolSvg(INDICATOR_WIDGET_CODES.panel, 'idle', catalog), /viewBox="0 0 280 140"/)
    } finally {
        unregisterPlugin(INDICATOR_WIDGETS_PLUGIN.id)
    }
})

test('新增 12 个图元的 SVG 导出使用声明尺寸', () => {
    const sizes = {
        [INDICATOR_WIDGET_CODES.ring]: '0 0 96 96',
        [INDICATOR_WIDGET_CODES.dual]: '0 0 148 64',
        [INDICATOR_WIDGET_CODES.trio]: '0 0 168 44',
        [INDICATOR_WIDGET_CODES.tag]: '0 0 104 26',
        [INDICATOR_WIDGET_CODES.count]: '0 0 76 76',
        [INDICATOR_WIDGET_CODES.door]: '0 0 88 88',
        [INDICATOR_WIDGET_CODES.signal]: '0 0 92 68',
        [INDICATOR_WIDGET_CODES.battery]: '0 0 132 48',
        [INDICATOR_WIDGET_CODES.steps]: '0 0 208 40',
        [INDICATOR_WIDGET_CODES.legend]: '0 0 268 32',
        [INDICATOR_WIDGET_CODES.fan]: '0 0 92 92',
        [INDICATOR_WIDGET_CODES.zone]: '0 0 240 104'
    }
    for (const [code, viewBox] of Object.entries(sizes)) {
        const svg = exportSymbolSvg(code, 'idle', catalog)
        assert.match(svg, new RegExp(`viewBox="${viewBox}"`), `${code} 尺寸不对`)
        assert.doesNotMatch(svg, /undefined|NaN/, `${code} 导出出现 undefined/NaN`)
    }
})

test('单灯与塔灯按各自布尔值点亮，灭态统一回落灰底', () => {
    const round = byId.get(INDICATOR_WIDGET_CODES.round)
    for (const [lit, fill] of [[true, '#18a058'], [false, '#eef0f3']]) {
        const parts = partsOf(INDICATOR_WIDGET_CODES.round, { lit })
        assert.ok(parts.some(part => part.fill === fill), `lit=${lit} 时缺少 ${fill}`)
    }
    const tower = byId.get(INDICATOR_WIDGET_CODES.tower)
    // 三盏灯各自独立：只开黄灯时，红/绿都必须是灭态灰。
    const onlyAmber = partsOf(INDICATOR_WIDGET_CODES.tower, { red: false, amber: true, green: false })
    assert.equal(litShells(onlyAmber, '#e6a23c'), 1, '黄灯应点亮一盏灯壳')
    assert.equal(litShells(onlyAmber, '#e74c3c'), 0)
    assert.equal(litShells(onlyAmber, '#18a058'), 0)
    assert.equal(fillCount(onlyAmber, '#ffffff'), 1, '只有亮着的灯才有白色内芯')
    assert.equal(fillCount(onlyAmber, '#eef0f3'), 2, '红/绿两盏保持灰底')
    const all = partsOf(INDICATOR_WIDGET_CODES.tower, { red: true, amber: true, green: true })
    for (const fill of ['#e74c3c', '#e6a23c', '#18a058']) {
        assert.equal(litShells(all, fill), 1, `${fill} 应点亮`)
    }
    assert.equal(fillCount(all, '#eef0f3'), 0, '全亮时不应残留灰底')
})

test('阀位指示与运行停止牌是互斥双态，不会两盏同时亮', () => {
    for (const [open, onColor] of [[true, '#18a058'], [false, '#e74c3c']]) {
        const parts = partsOf(INDICATOR_WIDGET_CODES.valve, { open })
        assert.ok(parts.some(part => part.fill === onColor), `open=${open} 时当前阀位未点亮 ${onColor}`)
        assert.equal(fillCount(parts, '#eef0f3'), 1, `open=${open} 时应恰好一盏灭`)
    }
    for (const [running, hot] of [[true, '#18a058'], [false, '#e74c3c']]) {
        const parts = partsOf(INDICATOR_WIDGET_CODES.plaque, { running })
        assert.ok(parts.some(part => part.fill === hot), `running=${running} 时缺少 ${hot}`)
        assert.equal(fillCount(parts, '#eef0f3'), 1, '另一行必须灭')
    }
})

test('光带与状态矩阵按序号点亮，越界序号收敛且不产生多余亮点', () => {
    const litCount = (level) => partsOf(INDICATOR_WIDGET_CODES.strip, { level })
        .filter(part => ['#18a058', '#e6a23c', '#e74c3c'].includes(part.fill)).length
    assert.equal(litCount(0), 0)
    assert.equal(litCount(3), 3)
    assert.equal(litCount(10), 10)
    // 分区：前 5 格绿、6–8 格黄、9–10 格红。
    const ten = partsOf(INDICATOR_WIDGET_CODES.strip, { level: 10 })
    assert.equal(fillCount(ten, '#18a058'), 5)
    assert.equal(fillCount(ten, '#e6a23c'), 3)
    assert.equal(fillCount(ten, '#e74c3c'), 2)

    const dots = (level) => fillCount(partsOf(INDICATOR_WIDGET_CODES.matrix, { level }), '#18a058')
    assert.equal(dots(0), 0)
    assert.equal(dots(7), 7)
    assert.equal(dots(20), 20)
    // 序号越界只会「少于」或「等于」总数，不会画出额外灯点。
    assert.ok(dots(40) <= 20)
})

test('指示灯面板六路灯位各走自己的名称与颜色', () => {
    const parts = partsOf(INDICATOR_WIDGET_CODES.panel, {
        lit1: true, lit2: false, lit3: true, lit4: true, lit5: false, lit6: true,
        lightColor1: '#111111', lightColor2: '#222222', lightColor3: '#333333',
        lightColor4: '#444444', lightColor5: '#555555', lightColor6: '#666666',
        name1: '甲', name2: '乙', name3: '丙', name4: '丁', name5: '戊', name6: '己'
    })
    for (const fill of ['#111111', '#333333', '#444444', '#666666']) {
        assert.equal(litShells(parts, fill), 1, `${fill} 应是点亮灯壳`)
    }
    // 灭态的两路只用灰，不会把配置的颜色画出来。
    for (const fill of ['#222222', '#555555']) {
        assert.equal(fillCount(parts, fill), 0, `${fill} 不该点亮`)
    }
    for (const name of ['甲', '乙', '丙', '丁', '戊', '己']) {
        assert.ok(parts.some(part => part.text === name), `缺少名称 ${name}`)
    }
})

test('环形灯与三灯横排：灯色、环心文字与三路各自独立', () => {
    const on = partsOf(INDICATOR_WIDGET_CODES.ring, { lit: true, lightColor: '#0a84ff', centerText: '备用', label: '2# 泵' })
    assert.equal(litShells(on, '#0a84ff'), 1, '环壳应点亮')
    assert.ok(on.some(part => part.text === '备用' && part.fill === '#0a84ff'), '环心文字应跟着灯色')
    assert.ok(on.some(part => part.text === '2# 泵'), '说明文字不随灯态变色')
    const off = partsOf(INDICATOR_WIDGET_CODES.ring, { lit: false, lightColor: '#0a84ff' })
    assert.equal(fillCount(off, '#0a84ff'), 0, '灭态不能残留灯色')
    assert.equal(fillCount(off, '#eef0f3'), 1)
    assert.ok(off.some(part => part.text === '运行' && part.fill === '#909399'), '灭态环心文字回落辅助色')

    const trio = partsOf(INDICATOR_WIDGET_CODES.trio, {
        lit1: false, lit2: true, lit3: true,
        lightColor1: '#aa0000', lightColor2: '#00aa00', lightColor3: '#0000aa',
        cap1: '一', cap2: '二', cap3: '三'
    })
    assert.equal(litShells(trio, '#aa0000'), 0, '第一路灭')
    assert.equal(litShells(trio, '#00aa00'), 1, '第二路亮')
    assert.equal(litShells(trio, '#0000aa'), 1, '第三路亮')
    assert.equal(fillCount(trio, '#eef0f3'), 1, '只有灭的那一路有灰底')
    for (const cap of ['一', '二', '三']) assert.ok(trio.some(part => part.text === cap), `缺少说明 ${cap}`)
    // 说明文字跟着灯态走：点亮那两路用主文字色，灭的那一路退回辅助色。
    assert.ok(trio.some(part => part.text === '一' && part.fill === '#909399'), '灭的说明应回落辅助色')
    for (const cap of ['二', '三']) {
        assert.ok(trio.some(part => part.text === cap && part.fill === '#303133'), `${cap} 点亮时说明应是主文字色`)
    }
})

test('双色指示灯两盏互斥：开态绿亮红灭，关态反过来', () => {
    const on = partsOf(INDICATOR_WIDGET_CODES.dual, { open: true, onText: '合闸', offText: '分闸' })
    assert.equal(litShells(on, '#18a058'), 1, '开态绿亮一盏')
    assert.equal(litShells(on, '#e74c3c'), 0, '开态红灯必须是灭态')
    assert.equal(fillCount(on, '#eef0f3'), 1)
    assert.ok(on.some(part => part.text === '合闸' && part.fill === '#18a058'), '开态文字跟灯色')
    assert.ok(on.some(part => part.text === '分闸' && part.fill === '#909399'), '灭态文字回落辅助色')

    const off = partsOf(INDICATOR_WIDGET_CODES.dual, { open: false })
    assert.equal(litShells(off, '#e74c3c'), 1, '关态红亮一盏')
    assert.equal(litShells(off, '#18a058'), 0)
    assert.equal(fillCount(off, '#eef0f3'), 1)
})

test('状态标签与计数灯牌：灭态回落灰，计数角标夹在 0…99', () => {
    const on = partsOf(INDICATOR_WIDGET_CODES.tag, { lit: true, lightColor: '#7a3ff2' })
    // 胶囊底是白底，点亮只换描边与圆点：不能要求 fill 也是标签色。
    assert.ok(on.some(part => part.stroke === '#7a3ff2'), '点亮时边框走标签色')
    assert.ok(on.some(part => part.fill === '#7a3ff2' && part.text === undefined), '点亮时圆点走标签色')
    assert.ok(on.some(part => part.text === '远程' && part.fill === '#7a3ff2'), '点亮时文字走标签色')

    const off = partsOf(INDICATOR_WIDGET_CODES.tag, { lit: false, lightColor: '#7a3ff2' })
    assert.equal(fillCount(off, '#7a3ff2'), 0, '灭态不能残留标签色')
    assert.ok(off.some(part => part.fill === '#c8c9cc'), '灭态圆点回落灰')
    assert.ok(off.some(part => part.text === '远程' && part.fill === '#909399'), '灭态文字回落辅助色')

    for (const [count, text] of [[7, '7'], [150, '99'], [-5, '0'], [3.6, '4']]) {
        const parts = partsOf(INDICATOR_WIDGET_CODES.count, { count })
        assert.ok(parts.some(part => part.text === text), `count=${count} 应显示 ${text}`)
    }
    const dark = partsOf(INDICATOR_WIDGET_CODES.count, { lit: false })
    assert.equal(fillCount(dark, '#e74c3c'), 0, '灭态角标不能是报警红')
    assert.ok(dark.some(part => part.fill === '#c8c9cc'), '灭态角标回落灰')
})

test('门磁状态：门扇宽度与把手跟着开关一起变', () => {
    const closed = partsOf(INDICATOR_WIDGET_CODES.door, { open: false, lightColor: '#2f7cf6' })
    const opened = partsOf(INDICATOR_WIDGET_CODES.door, { open: true, lightColor: '#2f7cf6' })
    // 门扇是面积最大的那块矩形（关门时是灯色实心、开门时是浅底描边）；
    // 右上角状态灯也是「灯色实心」，所以不能只按颜色挑，要按包围盒宽度挑最大的。
    const leafOf = (parts) => parts
        .filter(part => part.d && (part.fill === '#2f7cf6' || part.fill === '#f5f7fa'))
        .map(centerOf)
        .sort((a, b) => b.width - a.width)[0]
    // 把手是半径 2.2 的小圆（包围盒宽 4.4px）：关门时白色、开门时辅助色，
    // 所以按尺寸挑，不按颜色挑——状态灯的内芯也是白色小圆，会抢到同一个选择器。
    const handle = (parts) => parts
        .filter(part => part.d)
        .map(centerOf)
        .filter(box => box.width < 6)
    const closedLeaf = leafOf(closed)
    const openedLeaf = leafOf(opened)
    assert.ok(closedLeaf.width > openedLeaf.width, '开门时门扇应明显变窄')
    assert.ok(openedLeaf.width < closedLeaf.width / 2, '开门时门扇宽度不到关门的一半')
    assert.ok(handle(closed)[0].x > handle(opened)[0].x, '把手应跟着门扇边缘左移')
    // 关门时门扇本身也是灯色实心，所以状态灯要按「右上角、直径 16px 的灯壳」认，不能只数同色。
    const statusLamp = (parts) => parts
        .filter(part => part.fill === '#2f7cf6' && part.stroke === '#2f7cf6' && part.d)
        .map(centerOf)
        .filter(box => Math.round(box.width) === 16 && box.x > 60)
    assert.equal(statusLamp(opened).length, 1, '开门时状态灯亮')
    assert.equal(statusLamp(closed).length, 0, '关门时状态灯灭')
})

test('信号强度与电量按档位点亮，越界夹取且不出现额外格', () => {
    const bars = (level) => partsOf(INDICATOR_WIDGET_CODES.signal, { level, lightColor: '#123456' })
        .filter(part => part.fill === '#123456').length
    assert.equal(bars(0), 0)
    assert.equal(bars(2), 2)
    assert.equal(bars(4), 4)
    assert.equal(bars(9), 4, '越界上限夹到满格')
    assert.equal(bars(-1), 0, '越界下限夹到全灭')
    assert.equal(bars(2.6), 3, '档位先取整再比较')
    const signal = partsOf(INDICATOR_WIDGET_CODES.signal, { level: 4 })
    assert.equal(signal.filter(part => ['#18a058', '#e6a23c', '#e74c3c'].includes(part.fill)).length, 4)

    const cells = (percent) => partsOf(INDICATOR_WIDGET_CODES.battery, { percent, lightColor: '#123456' })
        .filter(part => part.fill === '#123456').length
    assert.equal(cells(0), 0)
    assert.equal(cells(24), 0)
    assert.equal(cells(26), 1)
    assert.equal(cells(75), 3)
    assert.equal(cells(100), 4)
    assert.equal(cells(150), 4, '越界上限夹到满格')
    assert.equal(cells(-30), 0, '越界下限夹到空格')
    for (const [percent, text] of [[0, '0%'], [150, '100%'], [-30, '0%']]) {
        assert.ok(partsOf(INDICATOR_WIDGET_CODES.battery, { percent }).some(part => part.text === text), `percent=${percent} 应显示 ${text}`)
    }
    // 极柱必须贴在电池壳右缘：壳 10→106，柱 106→112，中间留缝会看起来像两根零件。
    const shell = partsOf(INDICATOR_WIDGET_CODES.battery, {}).filter(part => part.fill === '#ffffff' && part.stroke === '#e4e7ed').map(centerOf)[0]
    const pole = partsOf(INDICATOR_WIDGET_CODES.battery, {}).filter(part => part.fill === '#e4e7ed' && part.d).map(centerOf)[0]
    assert.ok(Math.abs(pole.x - pole.width / 2 - (shell.x + shell.width / 2)) < 0.5, '极柱左缘应与电池壳右缘重合')
    // 百分比文字与电池壳中心对齐，不偏到右侧极柱上。
    const pct = partsOf(INDICATOR_WIDGET_CODES.battery, {}).find(part => part.text === '75%')
    assert.ok(Math.abs(pct.x - shell.x) < 2, `百分比文字应居中于电池壳（${pct.x} vs ${shell.x}）`)
})

test('步骤点灯：序号越界夹到 1…5，点亮圆点与连接线数量一致', () => {
    for (const [step, lit] of [[1, 1], [3, 3], [5, 5], [9, 5], [0, 1], [2.6, 3]]) {
        const parts = partsOf(INDICATOR_WIDGET_CODES.steps, { step, lightColor: '#123456' })
        assert.equal(parts.filter(part => part.fill === '#123456').length, lit, `step=${step} 应点亮 ${lit} 个圆点`)
        // 连接线只画 n-1 段：第 n 段之后仍应是浅灰。
        assert.equal(parts.filter(part => part.stroke === '#123456').length, Math.min(lit, 4), `step=${step} 连接线数量不对`)
        for (const n of ['1', '2', '3', '4', '5']) assert.ok(parts.some(part => part.text === n), `缺少序号 ${n}`)
        assert.equal(parts.filter(part => part.fill === '#ffffff').length, lit, `step=${step} 点亮圆点的序号应转白`)
    }
})

test('状态图例四组色点各走自己的颜色，区域状态卡第三行可独立熄灭', () => {
    const legend = partsOf(INDICATOR_WIDGET_CODES.legend, {
        item1: '甲', item2: '乙', item3: '丙', item4: '丁',
        legend1: '#010101', legend2: '#020202', legend3: '#030303', legend4: '#040404'
    })
    for (const fill of ['#010101', '#020202', '#030303', '#040404']) {
        assert.equal(fillCount(legend, fill), 1, `${fill} 应恰好一颗色点`)
    }
    for (const item of ['甲', '乙', '丙', '丁']) assert.ok(legend.some(part => part.text === item), `缺少图例 ${item}`)

    const zone = partsOf(INDICATOR_WIDGET_CODES.zone, {
        zone1: '进水', zone2: '加药', zone3: '出水',
        state1: '运行', state2: '备用', state3: '停机',
        lit1: true, lit2: true, lit3: false, lightColor: '#0a84ff'
    })
    // 点亮行是「圆点 + 状态文字」两笔同色，所以按几何部件（有 d）数圆点。
    assert.equal(zone.filter(part => part.d && part.fill === '#0a84ff').length, 2, '两行圆点点亮')
    assert.equal(zone.filter(part => part.text && part.fill === '#0a84ff').length, 2, '两行状态文字同色')
    assert.equal(fillCount(zone, '#c8c9cc'), 1, '熄灭行只有一个灰点')
    assert.ok(zone.some(part => part.text === '停机' && part.fill === '#909399'), '熄灭行状态文字回落辅助色')
    for (const text of ['运行', '备用', '进水', '加药', '出水']) {
        assert.ok(zone.some(part => part.text === text), `缺少 ${text}`)
    }
})

test('风机运行灯：扇叶与状态灯同时跟随 running', () => {
    const run = partsOf(INDICATOR_WIDGET_CODES.fan, { running: true, lightColor: '#0a84ff' })
    // 三片扇叶 + 一颗状态灯壳都走运行色。
    assert.equal(fillCount(run, '#0a84ff'), 3 + 1, '三片扇叶与状态灯应同时亮')
    const stop = partsOf(INDICATOR_WIDGET_CODES.fan, { running: false, lightColor: '#0a84ff' })
    assert.equal(fillCount(stop, '#0a84ff'), 0, '停机时不能残留运行色')
    assert.equal(fillCount(stop, '#e3e6ea'), 3, '三片扇叶回落灰')
    // 扇叶顶点在 JS 里算好，模板只留颜色差：停机不该把扇叶画丢。
    assert.equal(stop.filter(part => part.fill === '#e3e6ea').length, run.filter(part => part.fill === '#0a84ff').length - 1)
})

test('26 个图元的默认外观与数值取 0 / 100 时都不越界、不互压', () => {
    for (const symbol of catalog) {
        assertTextLayout(assert, symbol, resolveSymbolParts(symbol, {}).parts)
        for (const value of [0, 100]) {
            const config = {}
            for (const item of symbol.properties) if (item.kind === 'number') config[item.key] = value
            const result = resolveSymbolParts(symbol, config)
            assert.equal(result.failed, false, `${symbol.id} 数值 ${value} 求值失败`)
            assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/, `${symbol.id} 数值 ${value} 出现 NaN`)
            assertTextLayout(assert, symbol, result.parts)
        }
    }
})
