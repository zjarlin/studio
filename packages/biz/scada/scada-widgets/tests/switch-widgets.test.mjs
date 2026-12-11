import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { SWITCH_WIDGET_CODES, SWITCH_WIDGETS_PLUGIN } from '../frontend/plugins/switch-widgets/index.mjs'
import { assertPaintResolved, assertTextClearOfShapes, assertTextLayout, centerOf, lineAngle, pathBox } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = SWITCH_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
    const result = resolveSymbolParts(byId.get(code), config)
    assert.equal(result.failed, false, `${code} 模板求值失败`)
    return result.parts
}

const ACCENT = '#2f7cf6'
const GRAY_TRACK = '#dcdfe6'

test('42 个开关·旋钮图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(SWITCH_WIDGETS_PLUGIN.symbols.length, 42)
    assert.equal(new Set(SWITCH_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 42)
    assert.deepEqual(Object.values(SWITCH_WIDGET_CODES).sort(), SWITCH_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of SWITCH_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '开关·旋钮')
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
    const knob = byId.get(SWITCH_WIDGET_CODES.knob)
    const changed = resolveSymbolParts(knob, { position: 9, label: '自动' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '自动'))
    assert.equal(resolveSymbolParts(knob, {}).parts.some(part => part.text === '自动'), false)
    assert.ok(knob.parts.some(part => part.text === '手动'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(SWITCH_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(SWITCH_WIDGET_CODES.knob, { position: 7, label: '自动' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(SWITCH_WIDGET_CODES.knob, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />自动</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(SWITCH_WIDGET_CODES.knob, 'idle', catalog), /viewBox="0 0 120 124"/)
        assert.match(exportSymbolSvg(SWITCH_WIDGET_CODES.pair, 'idle', catalog), /viewBox="0 0 200 64"/)
        assert.match(exportSymbolSvg(SWITCH_WIDGET_CODES.vertical, 'idle', catalog), /viewBox="0 0 56 164"/)
    } finally {
        unregisterPlugin(SWITCH_WIDGETS_PLUGIN.id)
    }
})

test('拨动、方形、跷板与带灯开关按布尔值换轨色和把手位置', () => {
    // 胶囊：轨道配色 + 圆钮横向移动。
    const pill = code => partsOf(code, {})
    for (const [on, track, center] of [[true, ACCENT, 132], [false, GRAY_TRACK, 92]]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.pill, { on })
        assert.equal(parts.filter(part => part.fill === track).length, 1, `on=${on} 轨道配色不对`)
        const handle = parts.filter(part => part.fill === '#ffffff').map(part => pathBox(part.d))[0]
        assert.ok(Math.abs((handle.minX + handle.maxX) / 2 - center) < 0.01, `on=${on} 圆钮未落在 ${center}`)
    }
    assert.ok(pill(SWITCH_WIDGET_CODES.pill).some(part => part.text === '远程'))

    // 方形：把手由矩形平移，合上靠右。
    const squareOn = partsOf(SWITCH_WIDGET_CODES.square, { on: true })
    const squareOff = partsOf(SWITCH_WIDGET_CODES.square, { on: false })
    const squareHandle = parts => pathBox(parts.filter(part => part.fill === '#ffffff')[0].d)
    assert.ok(squareHandle(squareOn).minX > squareHandle(squareOff).minX, '方形把手未右移')
    assert.equal(squareOn.some(part => part.fill === ACCENT), true)
    assert.equal(squareOff.some(part => part.fill === GRAY_TRACK), true)

    // 跷板：白色面板从上盖滑到下盖，壳体颜色同步。
    const plateTop = parts => pathBox(parts.filter(part => part.fill === '#ffffff')[0].d)
    const rockerOn = partsOf(SWITCH_WIDGET_CODES.rocker, { on: true })
    const rockerOff = partsOf(SWITCH_WIDGET_CODES.rocker, { on: false })
    assert.equal(rockerOn.filter(part => part.fill === '#ffffff').length, 1, '跷板只能有一块白面板')
    assert.ok(plateTop(rockerOn).minY < plateTop(rockerOff).minY, '跷板白面板未随通断换位')
    assert.equal(rockerOn.some(part => part.fill === ACCENT), true)
    assert.equal(rockerOff.some(part => part.fill === GRAY_TRACK), true)
    assert.equal(rockerOn.some(part => part.text === '开'), true)
    assert.equal(rockerOff.some(part => part.text === '关'), true)

    // 带灯：灯环与按钮底色同时变，灭态不把强调色留下。
    const illuminatedOn = partsOf(SWITCH_WIDGET_CODES.illuminated, { on: true })
    const illuminatedOff = partsOf(SWITCH_WIDGET_CODES.illuminated, { on: false })
    assert.ok(illuminatedOn.some(part => part.stroke === ACCENT), '合上时灯环未点亮')
    assert.ok(illuminatedOn.some(part => part.fill === ACCENT), '合上时按钮底未点亮')
    assert.equal(illuminatedOff.some(part => part.fill === ACCENT), false, '断开时不该残留强调色')
    assert.equal(illuminatedOff.some(part => part.stroke === '#d5d8de'), true)
    assert.ok(illuminatedOn.some(part => part.text === '运行'))
    assert.ok(illuminatedOff.some(part => part.text === '停止'))
})

test('九档旋钮每档只有一根指针，角度随档位单调递增且左右对称', () => {
    for (const code of [SWITCH_WIDGET_CODES.knob, SWITCH_WIDGET_CODES.knobScale]) {
        const symbol = byId.get(code)
        const ticks = partsOf(code, { position: 1 }).filter(part => part.stroke === '#e4e7ed' && part.strokeWidth === 2).length
        assert.ok(ticks >= 9, `${code} 刻度线不足 9 根`)
        const angles = []
        for (let position = 1; position <= 9; position++) {
            const pointers = partsOf(code, { position }).filter(part => part.stroke === ACCENT && part.strokeWidth === 3)
            assert.equal(pointers.length, 1, `${code} 档位 ${position} 应只有一根指针，实际 ${pointers.length}`)
            angles.push(lineAngle(pointers[0]))
        }
        for (let i = 1; i < angles.length; i++) {
            assert.ok(angles[i] > angles[i - 1] + 1, `${code} 指针未随档位顺时针递增：${angles.map(v => v.toFixed(1)).join(',')}`)
        }
        // 首档 -120°、末档 +120°，每档 30°：两两差值都应接近 30°，且首尾关于正上方对称。
        for (let i = 1; i < angles.length; i++) {
            assert.ok(Math.abs(angles[i] - angles[i - 1] - 30) < 0.5, `${code} 档间距不是 30°：${angles[i - 1]} → ${angles[i]}`)
        }
        assert.ok(Math.abs(angles[0] + 120) < 0.5 && Math.abs(angles[8] - 120) < 0.5, `${code} 首尾档角度越界`)
        assert.ok(Math.abs(angles[0] + angles[8]) < 0.5, `${code} 指针未左右对称`)
        assert.equal(symbol.template.parameters.some(item => item.name === 'position'), true)
    }
    // 刻度旋钮的 1…9 数字常驻，不随档位增减。
    const numbers = partsOf(SWITCH_WIDGET_CODES.knobScale, { position: 5 })
        .filter(part => part.fontSize === 9)
        .map(part => part.text)
    assert.deepEqual(numbers.sort(), ['1', '2', '3', '4', '5', '6', '7', '8', '9'])
})

test('转换开关三档只深当前一项，指针指到对应方向', () => {
    const codes = [SWITCH_WIDGET_CODES.selector]
    for (const code of codes) {
        const directions = []
        for (const position of [1, 2, 3]) {
            const parts = partsOf(code, { position })
            const rows = parts.filter(part => part.y === 116)
            assert.equal(rows.length, 3, '三档文字应常驻')
            const deep = rows.filter(part => part.fill === '#303133')
            assert.equal(deep.length, 1, `档位 ${position} 应只有一项变深，实际 ${deep.length}`)
            assert.deepEqual(deep.map(part => part.text), [['手动', '停止', '自动'][position - 1]])
            const others = rows.filter(part => part.fill !== '#303133')
            assert.equal(others.length, 2)
            assert.ok(others.every(part => part.fill === '#909399'), '非当前档必须用辅助色')
            const pointer = parts.filter(part => part.stroke === ACCENT && part.strokeWidth === 3)
            assert.equal(pointer.length, 1, `档位 ${position} 应只有一根指针`)
            directions.push(lineAngle(pointer[0]))
        }
        assert.deepEqual(directions.map(value => Math.round(value)), [-90, 0, 90])
    }
})

test('拨码开关按 bits 的二进制位决定上下，位序与标签一一对应', () => {
    const popcount = value => value.toString(2).split('').filter(bit => bit === '1').length
    for (const bits of [0, 1, 5, 10, 15]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.dip, { bits })
        const handles = parts.filter(part => part.fill === ACCENT || part.fill === '#c0c4cc')
        assert.equal(handles.length, 4, '拨码固定四位')
        assert.equal(handles.filter(part => part.fill === ACCENT).length, popcount(bits), `bits=${bits} 抬起位数不对`)
        // 第 n 位抬起时，它的拨柄必须在上半格（y 从 12 起），否则在下半格（y 从 28 起）。
        const rows = handles.map((part, index) => ({ index, up: pathBox(part.d).minY < 20 }))
        for (const { index, up } of rows) {
            assert.equal(up, (bits >> index) % 2 === 1, `bits=${bits} 第 ${index + 1} 位方向不对`)
        }
    }
})

test('滑块与竖向滑块按百分比移动把手，越界值被夹在两端', () => {
    const handleCenter = parts => {
        const circle = parts.filter(part => part.fill === '#ffffff' && part.stroke === ACCENT)[0]
        return pathBox(circle.d)
    }
    const slideCenter = percent => {
        const box = handleCenter(partsOf(SWITCH_WIDGET_CODES.slide, { percent }))
        return (box.minX + box.maxX) / 2
    }
    const xs = [0, 25, 50, 75, 100].map(slideCenter)
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1], `滑块把手未随开度右移：${xs.join(',')}`)
    assert.ok(Math.abs(xs[0] - 70) < 0.01, '0% 把手应停在轨道左端')
    assert.ok(Math.abs(xs[4] - 154) < 0.01, '100% 把手应停在轨道右端')
    assert.equal(slideCenter(150), xs[4], '超过 100 应按 100 处理')
    assert.equal(slideCenter(-20), xs[0], '小于 0 应按 0 处理')
    // 把手半径 8：两端最多探出轨道 8px，不能顶出图元。
    assert.ok(xs[0] - 8 >= 0 && xs[4] + 8 <= byId.get(SWITCH_WIDGET_CODES.slide).width)

    const verticalCenter = percent => {
        const box = handleCenter(partsOf(SWITCH_WIDGET_CODES.vertical, { percent }))
        return (box.minY + box.maxY) / 2
    }
    const ys = [0, 25, 50, 75, 100].map(verticalCenter)
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] < ys[i - 1], `竖向滑块把手未随开度上移：${ys.join(',')}`)
    assert.ok(Math.abs(ys[0] - 120) < 0.01, '0% 把手应停在轨道下端')
    assert.ok(Math.abs(ys[4] - 10) < 0.01, '100% 把手应停在轨道上端')
    assert.equal(verticalCenter(150), ys[4], '竖向滑块超过 100 应按 100 处理')
    assert.equal(verticalCenter(-20), ys[0], '竖向滑块小于 0 应按 0 处理')
    assert.ok(ys[4] - 8 >= 0 && ys[0] + 8 <= byId.get(SWITCH_WIDGET_CODES.vertical).height)
})

test('双联两路独立，钥匙与限位开关的形态跟着自己的布尔值走', () => {
    const pair = partsOf(SWITCH_WIDGET_CODES.pair, { on1: true, on2: false })
    assert.equal(pair.filter(part => part.fill === ACCENT).length, 1, '双联只该有一路合上')
    assert.equal(pair.filter(part => part.fill === GRAY_TRACK).length, 1, '双联另一路必须断开')
    // 卡片底色也是白色，把手要按尺寸挑出来（直径 16），不能只看 fill。
    const pairHandles = parts => parts
        .filter(part => part.fill === '#ffffff')
        .map(part => pathBox(part.d))
        .filter(box => box.maxX - box.minX < 30)
    const handles = pairHandles(pair)
    assert.equal(handles.length, 2)
    assert.ok(handles[0].minX > handles[1].minX, '合上那路把手应靠右')
    const mirrored = partsOf(SWITCH_WIDGET_CODES.pair, { on1: false, on2: true })
    const mirroredHandles = pairHandles(mirrored)
    assert.equal(mirroredHandles.length, 2)
    assert.ok(mirroredHandles[1].minX > mirroredHandles[0].minX, '反过来合上时第二路应靠右')

    // 钥匙：锁芯竖槽颜色与状态文字同步。
    const keyOn = partsOf(SWITCH_WIDGET_CODES.key, { on: true })
    const keyOff = partsOf(SWITCH_WIDGET_CODES.key, { on: false })
    assert.ok(keyOn.some(part => part.fill === ACCENT))
    assert.ok(keyOff.some(part => part.fill === '#909399'))
    assert.ok(keyOn.some(part => part.text === '已授权' && part.fill === '#18a058'))
    assert.ok(keyOff.some(part => part.text === '未授权' && part.fill === '#909399'))

    // 限位：触发时摆杆倒下（端点下移），滚轮与文字一起变强调绿。
    const lever = parts => pathBox(parts.filter(part => part.stroke === '#18a058' || part.stroke === '#303133')
        .filter(part => part.strokeWidth === 3)[0].d)
    const limitOn = partsOf(SWITCH_WIDGET_CODES.limit, { on: true })
    const limitOff = partsOf(SWITCH_WIDGET_CODES.limit, { on: false })
    assert.ok(lever(limitOn).maxY > lever(limitOff).maxY, '触发时摆杆应倒下')
    assert.equal(limitOn.filter(part => part.fill === '#18a058').length >= 1, true, '触发滚轮应为强调绿')
    assert.ok(limitOn.some(part => part.text === '已触发'))
    assert.ok(limitOff.some(part => part.text === '未触发'))
})

test('四档旋钮、带标签旋钮与隔离开关：档位夹取后恒有且只有一根指针', () => {
    // 四档：-90/-30/30/90，越界值夹到首末档，绝不出现「一根指针都没有」。
    const four = [1, 2, 3, 4, 0, 9, -5].map(position => {
        const pointers = partsOf(SWITCH_WIDGET_CODES.rotaryFour, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 3)
        assert.equal(pointers.length, 1, `四档旋钮 position=${position} 应只有一根指针`)
        return Math.round(lineAngle(pointers[0]))
    })
    assert.deepEqual(four, [-90, -30, 30, 90, -90, 90, -90])
    // 刻度线常驻四根，不随档位增减（表盘外圈整圆同色，按「线段且无弧命令」挑出来）。
    assert.equal(partsOf(SWITCH_WIDGET_CODES.rotaryFour, { position: 1 })
        .filter(part => part.stroke === '#e4e7ed' && part.strokeWidth === 2 && !part.d.includes('A')).length, 4)
    assert.ok(partsOf(SWITCH_WIDGET_CODES.rotaryFour, { position: 2 }).some(part => part.text === '停止'))

    // 带标签旋钮与隔离开关：三档文字常驻，只有当前档变深，指针唯一。
    // 带标签旋钮的三个标签分布在左/上/右（y 分别为 98/20/98），隔离开关三个都在 y=122 一排。
    for (const [code, width, labels] of [
        [SWITCH_WIDGET_CODES.rotaryLabeled, 4, ['手动', '停止', '自动']],
        [SWITCH_WIDGET_CODES.isolator, 5, ['合', '停', '分']]
    ]) {
        const angles = []
        for (const position of [1, 2, 3, 0, 9]) {
            const parts = partsOf(code, { position })
            const pointers = parts.filter(part => part.stroke === ACCENT && part.strokeWidth === width)
            assert.equal(pointers.length, 1, `${code} position=${position} 应只有一根指针`)
            angles.push(Math.round(lineAngle(pointers[0])))
            const deep = parts.filter(part => part.text && part.fill === '#303133' && part.fontSize === 9 + (code === SWITCH_WIDGET_CODES.isolator ? 0 : 1))
            assert.equal(deep.length, 1, `${code} position=${position} 应只有一项文字变深`)
        }
        // 1→左 2→中 3→右；0 与 9 分别夹到两端。
        assert.deepEqual(angles, [-90, 0, 90, -90, 90])
        // 三档文字常驻，其中恰好一项是主文字色，其余是辅助色。
        const rows = partsOf(code, { position: 2 }).filter(part => labels.includes(part.text))
        assert.deepEqual(rows.map(part => part.text).sort(), [...labels].sort(), `${code} 三档文字应常驻`)
        assert.equal(rows.filter(part => part.fill === '#303133').length, 1, `${code} 应只有当前档变深`)
    }
})

test('摇杆五个方向各一个落点，越界值回落到端点档', () => {
    // 方向 1 上 / 2 右 / 3 下 / 4 左 / 5 中，落点偏差 22px。
    const expected = { 1: [66, 40], 2: [88, 62], 3: [66, 84], 4: [44, 62], 5: [66, 62] }
    for (const [direction, [x, y]] of Object.entries(expected)) {
        const heads = partsOf(SWITCH_WIDGET_CODES.joystick, { direction: Number(direction) })
            .filter(part => part.fill === ACCENT)
        assert.equal(heads.length, 1, `direction=${direction} 应只有一个摇杆头`)
        const center = centerOf(heads[0])
        assert.ok(Math.abs(center.x - x) < 0.01 && Math.abs(center.y - y) < 0.01,
            `direction=${direction} 摇杆头落在 (${center.x},${center.y})，应为 (${x},${y})`)
    }
    // 0 与 9 越界：夹取到 1（上）与 5（中），不会一个头都没有。
    assert.ok(Math.abs(centerOf(partsOf(SWITCH_WIDGET_CODES.joystick, { direction: 0 })
        .filter(part => part.fill === ACCENT)[0]).y - 40) < 0.01)
    assert.ok(Math.abs(centerOf(partsOf(SWITCH_WIDGET_CODES.joystick, { direction: 9 })
        .filter(part => part.fill === ACCENT)[0]).y - 62) < 0.01)
})

test('百分比拨盘点亮段数等于夹取后的 floor(percent/5)，读数同步夹取', () => {
    const lit = percent => partsOf(SWITCH_WIDGET_CODES.percentDial, { percent })
        .filter(part => part.fill === ACCENT).length
    for (const [percent, count] of [[0, 0], [4, 0], [5, 1], [25, 5], [33, 6], [50, 10], [99, 19], [100, 20], [150, 20], [-30, 0]]) {
        assert.equal(lit(percent), count, `percent=${percent} 点亮 ${lit(percent)} 段，应为 ${count}`)
    }
    const readout = percent => partsOf(SWITCH_WIDGET_CODES.percentDial, { percent })
        .filter(part => part.fontSize === 15).map(part => part.text).join('')
    assert.equal(readout(150), '100%')
    assert.equal(readout(-30), '0%')
    // 20 段底色常驻：灭掉的段必须是浅灰，不能整块消失。
    const off = partsOf(SWITCH_WIDGET_CODES.percentDial, { percent: 0 }).filter(part => part.fill === '#eceef2')
    assert.equal(off.length, 20)
})

test('八位拨码按 bits 的二进制位决定拨柄上下，越界值夹到 0…255', () => {
    const ups = bits => partsOf(SWITCH_WIDGET_CODES.dipEight, { bits })
        .filter(part => part.fill === ACCENT || part.fill === '#c0c4cc')
        .map((part, index) => (pathBox(part.d).minY < 20 ? index + 1 : 0))
        .filter(Boolean)
    assert.deepEqual(ups(0), [])
    assert.deepEqual(ups(1), [1])
    assert.deepEqual(ups(5), [1, 3])
    assert.deepEqual(ups(85), [1, 3, 5, 7])
    assert.deepEqual(ups(255), [1, 2, 3, 4, 5, 6, 7, 8])
    // 300 夹成 255（全部抬起），-4 夹成 0（全部落下）。
    assert.deepEqual(ups(300), ups(255))
    assert.deepEqual(ups(-4), [])
    // 八位拨柄与权重标签常驻。
    const weights = partsOf(SWITCH_WIDGET_CODES.dipEight, { bits: 85 })
        .filter(part => part.fontSize === 8).map(part => part.text)
    assert.deepEqual(weights, ['1', '2', '4', '8', '16', '32', '64', '128'])
})

test('档位滑块把手吸附到三个停位，档位越界夹到首末档', () => {
    const stopOf = position => {
        const handle = partsOf(SWITCH_WIDGET_CODES.stepSlide, { position })
            .filter(part => part.fill === '#ffffff' && part.stroke === ACCENT)
        assert.equal(handle.length, 1, `position=${position} 应只有一个把手`)
        return Math.round(centerOf(handle[0]).x)
    }
    assert.deepEqual([1, 2, 3, 0, 9, 2.4].map(stopOf), [46, 110, 174, 46, 174, 110])
    // 每次只有一段填充：把手左边那截，宽度随档位递增。
    const filled = position => partsOf(SWITCH_WIDGET_CODES.stepSlide, { position })
        .filter(part => part.fill === ACCENT && pathBox(part.d).maxY - pathBox(part.d).minY < 8)
    assert.equal(filled(1).length, 1)
    assert.ok(pathBox(filled(3)[0].d).maxX > pathBox(filled(2)[0].d).maxX)
})

test('三联开关三路各自独立，合上数等于参数为真的路数', () => {
    for (const on1 of [true, false]) {
        for (const on2 of [true, false]) {
            for (const on3 of [true, false]) {
                const parts = partsOf(SWITCH_WIDGET_CODES.triple, { on1, on2, on3 })
                const expected = [on1, on2, on3].filter(Boolean).length
                assert.equal(parts.filter(part => part.fill === ACCENT).length, expected,
                    `on1=${on1} on2=${on2} on3=${on3} 亮起的轨道数不对`)
                assert.equal(parts.filter(part => part.fill === GRAY_TRACK).length, 3 - expected)
                // 每路把手位置由自己那一路决定：合上靠右（cx+16），断开靠左（cx-16）。
                // 卡片底色也是白色（直径远大于把手），按尺寸挑出直径 14 的把手。
                const handles = parts
                    .filter(part => part.fill === '#ffffff')
                    .map(part => centerOf(part))
                    .filter(center => center.width < 20)
                    .map(center => center.x)
                const centers = [46, 130, 214]
                    ;[on1, on2, on3].forEach((on, index) => {
                        assert.ok(Math.abs(handles[index] - (centers[index] + (on ? 16 : -16))) < 0.01,
                            `第 ${index + 1} 路把手位置不对`)
                    })
            }
        }
    }
})

test('急停、按钮开关与脚踏按下时只下移承压面，状态文字不被盖住', () => {
    // 急停：蘑菇头下沉 3px，底边仍高于标签顶边（99 - 10 = 89）。
    for (const pressed of [false, true]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.emergencyStop, { pressed })
        const cap = parts.filter(part => part.fill === '#a93226' || part.fill === '#e74c3c')[0]
        const box = pathBox(cap.d)
        assert.ok(Math.abs((box.minY + box.maxY) / 2 - (pressed ? 54 : 51)) < 0.01, '急停蘑菇头未随按下下沉')
        assert.ok(box.maxY < 89, '急停蘑菇头压住了文字')
        assert.ok(parts.some(part => part.text === (pressed ? '已拍下' : '正常')))
    }

    // 按钮开关：内盘下沉 2px，按钮文字跟着下沉，始终在内盘里。
    for (const pressed of [false, true]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.push, { pressed })
        const dial = parts.filter(part => part.fill === '#ffffff' || part.fill === '#dcdfe6')[0]
        const box = pathBox(dial.d)
        assert.ok(Math.abs((box.minY + box.maxY) / 2 - (pressed ? 48 : 46)) < 0.01, '按钮内盘未随按下下沉')
        const text = parts.filter(part => part.fontSize === 10)[0]
        assert.equal(text.y, pressed ? 52 : 50, '按钮文字未跟内盘一起下沉')
    }

    // 脚踏：踏板多边形前缘下沉 12px（34 → 46），并换成强调色。
    const plate = parts => parts.filter(part => part.fill === '#eef1f5' || part.fill === ACCENT)
        .map(part => pathBox(part.d)).filter(box => box.maxX - box.minX > 80)[0]
    const pedalUp = plate(partsOf(SWITCH_WIDGET_CODES.pedal, { pressed: false }))
    const pedalDown = plate(partsOf(SWITCH_WIDGET_CODES.pedal, { pressed: true }))
    assert.equal(pedalUp.minY, 34)
    assert.equal(pedalDown.minY, 46)
    assert.ok(partsOf(SWITCH_WIDGET_CODES.pedal, { pressed: true }).some(part => part.fill === ACCENT))
})

test('小型拨钮、横向跷板与横条带灯开关按通断换位换色', () => {
    // 小型拨钮：把手在 62 / 74 之间换位。
    const mini = on => centerOf(partsOf(SWITCH_WIDGET_CODES.miniToggle, { on })
        .filter(part => part.fill === '#ffffff')[0]).x
    assert.equal(mini(false), 62)
    assert.equal(mini(true), 74)
    assert.ok(partsOf(SWITCH_WIDGET_CODES.miniToggle, { on: false }).some(part => part.fill === GRAY_TRACK))

    // 横向跷板：白面板在左右两半之间换位。
    const rocker = on => centerOf(partsOf(SWITCH_WIDGET_CODES.rockerHorizontal, { on })
        .filter(part => part.fill === '#ffffff')[0]).x
    assert.equal(rocker(false), 35)
    assert.equal(rocker(true), 77)
    assert.ok(partsOf(SWITCH_WIDGET_CODES.rockerHorizontal, { on: true }).some(part => part.text === '已合'))
    assert.ok(partsOf(SWITCH_WIDGET_CODES.rockerHorizontal, { on: false }).some(part => part.text === '已分'))

    // 横条带灯：灯珠、边框与右侧文案同时点亮，断开时不留强调色。
    const barOn = partsOf(SWITCH_WIDGET_CODES.illuminatedBar, { on: true })
    const barOff = partsOf(SWITCH_WIDGET_CODES.illuminatedBar, { on: false })
    assert.equal(barOn.filter(part => part.fill === ACCENT).length, 2, '合上时灯珠与文字都应为强调色')
    assert.equal(barOff.filter(part => part.fill === ACCENT).length, 0, '断开时不该残留强调色')
    assert.ok(barOff.some(part => part.fill === '#eef0f3'), '断开时灯珠应为灭态灰')
    assert.ok(barOn.some(part => part.text === '运行'))
    assert.ok(barOff.some(part => part.text === '停机'))
})

test('带灯旋钮的灯环、指针与三档文字共用一个夹取值', () => {
    // 三档指针 -90/0/90：越界值夹到首末档，指针恒为一根。
    const angles = [1, 2, 3, 0, 9].map(position => {
        const pointers = partsOf(SWITCH_WIDGET_CODES.lampKnob, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 4)
        assert.equal(pointers.length, 1, `带灯旋钮 position=${position} 应只有一根指针`)
        return Math.round(lineAngle(pointers[0]))
    })
    assert.deepEqual(angles, [-90, 0, 90, -90, 90])
    // 灯环是外圈 r=34 的描边：点亮取 lightColor，熄灭回落到固定浅灰。
    const ring = parts => parts.filter(part => part.strokeWidth === 3 && part.fill === 'none')[0]
    assert.equal(ring(partsOf(SWITCH_WIDGET_CODES.lampKnob, { lit: true })).stroke, ACCENT)
    assert.equal(ring(partsOf(SWITCH_WIDGET_CODES.lampKnob, { lit: false })).stroke, '#d5d8de')
    // 自定义灯环色必须原样落到描边上（颜色表达式不回退成参数名字符串）。
    assert.equal(ring(partsOf(SWITCH_WIDGET_CODES.lampKnob, { lit: true, lightColor: '#18a058' })).stroke, '#18a058')
    // 三档文字常驻，只有当前档是主文字色。
    for (const position of [1, 2, 3]) {
        const rows = partsOf(SWITCH_WIDGET_CODES.lampKnob, { position })
            .filter(part => ['手动', '停止', '自动'].includes(part.text))
        assert.deepEqual(rows.map(part => part.text), ['手动', '停止', '自动'])
        assert.equal(rows.filter(part => part.fill === '#303133').length, 1, `position=${position} 应只有当前档变深`)
    }
    // 灯环与状态文字同源：点亮是「允许操作」，熄灭是「禁止操作」。
    assert.ok(partsOf(SWITCH_WIDGET_CODES.lampKnob, { lit: true }).some(part => part.text === '允许操作' && part.fill === ACCENT))
    assert.ok(partsOf(SWITCH_WIDGET_CODES.lampKnob, { lit: false }).some(part => part.text === '禁止操作' && part.fill === '#909399'))
})

test('点动按钮按下时内盘下沉换色，提示文字常驻', () => {
    for (const pressed of [false, true]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.momentary, { pressed })
        const dial = parts.filter(part => part.fill === '#ffffff' || part.fill === ACCENT)[0]
        const box = pathBox(dial.d)
        assert.ok(Math.abs((box.minY + box.maxY) / 2 - (pressed ? 46 : 44)) < 0.01, '点动按钮内盘未随按下下沉')
        // 按下时内盘换强调色，文字跟着换成白字；未按下是白底深字。
        assert.equal(dial.fill, pressed ? ACCENT : '#ffffff')
        const caption = parts.filter(part => part.fontSize === 10)[0]
        assert.equal(caption.y, pressed ? 50 : 48, '点动按钮文字未跟内盘一起下沉')
        assert.equal(caption.fill, pressed ? '#ffffff' : '#303133')
    }
    // 第三行操作提示不随按下状态变化，避免按下时整块文字上下跳。
    for (const pressed of [false, true]) {
        assert.ok(partsOf(SWITCH_WIDGET_CODES.momentary, { pressed }).some(part => part.text === '按住生效' && part.y === 102))
    }
    assert.ok(partsOf(SWITCH_WIDGET_CODES.momentary, { pressed: true }).some(part => part.text === '已按下'))
    assert.ok(partsOf(SWITCH_WIDGET_CODES.momentary, { pressed: false }).some(part => part.text === '待操作'))
})

test('钥匙选择开关的锁芯槽按档位转三向，越界夹到两端', () => {
    const angles = [1, 2, 3, 0, 9, -4].map(position => {
        const slots = partsOf(SWITCH_WIDGET_CODES.keySelector, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 4)
        assert.equal(slots.length, 1, `钥匙选择开关 position=${position} 应只有一根锁芯槽`)
        return Math.round(lineAngle(slots[0]))
    })
    assert.deepEqual(angles, [-90, 0, 90, -90, 90, -90])
    // 三档文字与档位文字常驻。
    const parts = partsOf(SWITCH_WIDGET_CODES.keySelector, { position: 3 })
    assert.deepEqual(parts.filter(part => ['就位', '停止', '退出'].includes(part.text)).map(part => part.text),
        ['就位', '停止', '退出'])
    assert.ok(parts.some(part => part.text === '当前：停止'))
})

test('十档旋钮十档均分 252 度，指针唯一且越界夹到首末档', () => {
    const angles = []
    for (let position = 1; position <= 10; position++) {
        const pointers = partsOf(SWITCH_WIDGET_CODES.tenKnob, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 3)
        assert.equal(pointers.length, 1, `十档旋钮 position=${position} 应只有一根指针`)
        angles.push(Math.round(lineAngle(pointers[0])))
    }
    // -126° 起、每档 28°、末档 +126°：首末档关于正上方对称。
    assert.deepEqual(angles, [-126, -98, -70, -42, -14, 14, 42, 70, 98, 126])
    // 越界值夹到首末档，不会一根指针都没有。
    assert.equal(Math.round(lineAngle(partsOf(SWITCH_WIDGET_CODES.tenKnob, { position: 0 })
        .filter(part => part.stroke === ACCENT && part.strokeWidth === 3)[0])), -126)
    assert.equal(Math.round(lineAngle(partsOf(SWITCH_WIDGET_CODES.tenKnob, { position: 99 })
        .filter(part => part.stroke === ACCENT && part.strokeWidth === 3)[0])), 126)
    // 十个刻度数字常驻，与指针数量无关。
    assert.deepEqual(partsOf(SWITCH_WIDGET_CODES.tenKnob, { position: 1 })
        .filter(part => part.fontSize === 8).map(part => part.text),
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
})

test('提升手柄三档停位 -60/0/60，端点圆与粗线始终成对', () => {
    const angles = [1, 2, 3, 0, 9].map(position => {
        const grips = partsOf(SWITCH_WIDGET_CODES.handle, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 7)
        assert.equal(grips.length, 1, `提升手柄 position=${position} 应只有一根手柄`)
        return Math.round(lineAngle(grips[0]))
    })
    assert.deepEqual(angles, [-60, 0, 60, -60, 60])
    // 手柄端点圆 r=8 与手柄同档出现，不会「有线没头」。
    for (const position of [1, 2, 3]) {
        const knobs = partsOf(SWITCH_WIDGET_CODES.handle, { position })
            .filter(part => part.fill === ACCENT).map(part => centerOf(part)).filter(center => Math.abs(center.width - 16) < 0.01)
        assert.equal(knobs.length, 1, `提升手柄 position=${position} 应只有一个端点圆`)
    }
    // 三档文字常驻，只有当前档变深。
    const rows = partsOf(SWITCH_WIDGET_CODES.handle, { position: 1 }).filter(part => ['上升', '停止', '下降'].includes(part.text))
    assert.deepEqual(rows.map(part => part.text), ['上升', '停止', '下降'])
    assert.equal(rows.filter(part => part.fill === '#303133').length, 1)
})

test('断路器合闸换手柄位置，跳闸灯与合闸状态互不影响', () => {
    const handleY = (on, tripped) => Math.round(pathBox(partsOf(SWITCH_WIDGET_CODES.breaker, { on, tripped })
        .filter(part => part.fill === ACCENT || part.fill === '#c0c4cc')[0].d).minY)
    // 四种组合：合闸/跳闸各走各的表达式，不做「二选一」。
    assert.equal(handleY(false, false), 62)
    assert.equal(handleY(true, false), 30)
    assert.equal(handleY(true, true), 30)
    assert.equal(handleY(false, true), 62)
    // 跳闸灯：跳闸时取 stopColor，正常时是灭态灰，与手柄位置无关。
    for (const on of [true, false]) {
        assert.equal(partsOf(SWITCH_WIDGET_CODES.breaker, { on, tripped: true })
            .filter(part => part.fill === '#c0392b').length >= 1, true, `on=${on} 跳闸灯未点亮`)
        const idle = partsOf(SWITCH_WIDGET_CODES.breaker, { on, tripped: false })
        assert.equal(idle.filter(part => part.fill === '#e4e7ed').length, 1, `on=${on} 跳闸灯应为灭态`)
        assert.equal(idle.some(part => part.fill === '#c0392b'), false, `on=${on} 未跳闸不该有红色`)
    }
})

test('鼓形控制器三档手柄 -90/0/90，越界夹到两端', () => {
    const angles = [1, 2, 3, 0, 9].map(position => {
        const grips = partsOf(SWITCH_WIDGET_CODES.drum, { position })
            .filter(part => part.stroke === ACCENT && part.strokeWidth === 5)
        assert.equal(grips.length, 1, `鼓形控制器 position=${position} 应只有一根手柄`)
        return Math.round(lineAngle(grips[0]))
    })
    assert.deepEqual(angles, [-90, 0, 90, -90, 90])
    assert.ok(partsOf(SWITCH_WIDGET_CODES.drum, { position: 2 }).some(part => part.text === '当前：停止'))
})

test('四联拨钮十六种组合各管各的，亮起数与合上路数一致', () => {
    for (let mask = 0; mask < 16; mask++) {
        const on = [0, 1, 2, 3].map(index => Boolean(mask & (1 << index)))
        const config = { on1: on[0], on2: on[1], on3: on[2], on4: on[3] }
        const parts = partsOf(SWITCH_WIDGET_CODES.quad, config)
        const expected = on.filter(Boolean).length
        assert.equal(parts.filter(part => part.fill === ACCENT).length, expected,
            `四联拨钮 ${JSON.stringify(config)} 亮起轨道数不对`)
        assert.equal(parts.filter(part => part.fill === GRAY_TRACK).length, 4 - expected)
        // 四路把手 cx 各自 ±11：卡片底色也是白色，按直径 12 挑出把手。
        const handles = parts.filter(part => part.fill === '#ffffff')
            .map(part => centerOf(part)).filter(center => Math.abs(center.width - 12) < 0.01)
        assert.equal(handles.length, 4)
        const centers = [58, 162, 58, 162]
            ;[0, 1, 2, 3].forEach(index => {
                assert.ok(Math.abs(handles[index].x - (centers[index] + (on[index] ? 11 : -11))) < 0.01,
                    `第 ${index + 1} 路把手位置不对`)
            })
    }
})

test('竖向档位滑块 1 在下 3 在上，越界夹到首末档', () => {
    const stopY = position => {
        const handles = partsOf(SWITCH_WIDGET_CODES.verticalStep, { position })
            .filter(part => part.fill === '#ffffff' && part.stroke === ACCENT)
        assert.equal(handles.length, 1, `position=${position} 应只有一个把手`)
        return Math.round(centerOf(handles[0]).y)
    }
    assert.deepEqual([1, 2, 3, 0, 9].map(stopY), [144, 90, 36, 144, 36])
    // 档位数字 1/2/3 与档位文字常驻；当前档数字变深。
    const parts = partsOf(SWITCH_WIDGET_CODES.verticalStep, { position: 3 })
    assert.deepEqual(parts.filter(part => part.fontSize === 8).map(part => part.text), ['1', '2', '3'])
    assert.equal(parts.filter(part => part.fontSize === 8 && part.fill === '#303133').length, 1)
    assert.ok(parts.some(part => part.text === '第 2 档'))
})

test('百分比旋钮点亮段数等于夹取后的 floor(percent/5)', () => {
    const lit = percent => partsOf(SWITCH_WIDGET_CODES.percentKnob, { percent })
        .filter(part => part.fill === ACCENT).length
    for (const [percent, count] of [[0, 0], [25, 5], [33, 6], [50, 10], [100, 20], [150, 20], [-30, 0]]) {
        assert.equal(lit(percent), count, `percent=${percent} 点亮 ${lit(percent)} 段，应为 ${count}`)
    }
    // 20 段底色常驻；读数与点亮段数共用同一个夹取值。
    assert.equal(partsOf(SWITCH_WIDGET_CODES.percentKnob, { percent: 0 })
        .filter(part => part.fill === '#eceef2').length, 20)
    const readout = percent => partsOf(SWITCH_WIDGET_CODES.percentKnob, { percent })
        .filter(part => part.fontSize === 16).map(part => part.text).join('')
    assert.equal(readout(150), '100%')
    assert.equal(readout(-30), '0%')
    assert.equal(readout(33), '33%')
})

test('钥匙复位急停拍下时蘑菇头下沉，锁孔与复位说明常驻', () => {
    for (const pressed of [false, true]) {
        const parts = partsOf(SWITCH_WIDGET_CODES.emergencyKey, { pressed })
        const cap = parts.filter(part => part.fill === '#a93226' || part.fill === '#c0392b')[0]
        const box = pathBox(cap.d)
        assert.ok(Math.abs((box.minY + box.maxY) / 2 - (pressed ? 49 : 46)) < 0.01, '钥匙复位急停蘑菇头未随拍下下沉')
        // 白色十字两根线随蘑菇头一起移动，不会留在原位割裂按钮。
        const cross = parts.filter(part => part.stroke === '#ffffff').map(part => pathBox(part.d))
        assert.equal(cross.length, 2)
        assert.ok(cross.every(item => Math.abs((item.minY + item.maxY) / 2 - (pressed ? 49 : 46)) < 0.01))
        // 钥匙锁孔（r=12）与竖槽常驻，是「钥匙复位」与普通急停的唯一区别。
        assert.equal(parts.filter(part => part.fill === '#f7f8fa').length, 1)
        assert.ok(parts.some(part => part.stroke === '#909399' && part.strokeWidth === 3))
    }
    assert.ok(partsOf(SWITCH_WIDGET_CODES.emergencyKey, { pressed: true }).some(part => part.text === '已拍下 · 待复位'))
    assert.ok(partsOf(SWITCH_WIDGET_CODES.emergencyKey, { pressed: false }).some(part => part.text === '正常'))
})

test('刀开关合闸时触刀落到右触点，分闸时抬起', () => {
    const blade = on => partsOf(SWITCH_WIDGET_CODES.knife, { on })
        .filter(part => part.strokeWidth === 5)[0]
    assert.equal(Math.round(pathBox(blade(true).d).minY + (pathBox(blade(true).d).maxY - pathBox(blade(true).d).minY) / 2), 84)
    assert.equal(blade(true).stroke, ACCENT)
    assert.equal(blade(false).stroke, '#909399')
    // 分闸时触刀另一个端点抬到 y=46：包围盒纵向明显更高。
    assert.ok(pathBox(blade(true).d).maxY - pathBox(blade(true).d).minY < 4, '合闸时触刀应是水平线')
    assert.equal(pathBox(blade(false).d).minY, 46)
    assert.ok(partsOf(SWITCH_WIDGET_CODES.knife, { on: true }).some(part => part.text === '已合' && part.fill === '#18a058'))
    assert.ok(partsOf(SWITCH_WIDGET_CODES.knife, { on: false }).some(part => part.text === '已分'))
})

test('十字摇杆四个方向灯只亮当前一盏，摇杆头跟着方向走', () => {
    const expected = { 1: [74, 52], 2: [94, 72], 3: [74, 92], 4: [54, 72], 5: [74, 72] }
    for (const [direction, [x, y]] of Object.entries(expected)) {
        const parts = partsOf(SWITCH_WIDGET_CODES.joystickCross, { direction: Number(direction) })
        // 摇杆头 r=11（直径 22），方向灯 r=6（直径 12），按尺寸区分。
        const heads = parts.filter(part => part.fill === ACCENT)
            .map(part => centerOf(part)).filter(center => Math.abs(center.width - 22) < 0.01)
        assert.equal(heads.length, 1, `direction=${direction} 应只有一个摇杆头`)
        assert.ok(Math.abs(heads[0].x - x) < 0.01 && Math.abs(heads[0].y - y) < 0.01,
            `direction=${direction} 摇杆头落在 (${heads[0].x},${heads[0].y})，应为 (${x},${y})`)
        // 四盏方向灯只有当前那盏是强调色；居中档一盏都不亮。
        const lamps = parts.filter(part => part.fill === ACCENT)
            .map(part => centerOf(part)).filter(center => Math.abs(center.width - 12) < 0.01)
        assert.equal(lamps.length, Number(direction) <= 4 ? 1 : 0, `direction=${direction} 点亮的方向灯数不对`)
        assert.equal(parts.filter(part => part.fill === '#e4e7ed').length, 4 - lamps.length)
    }
    // 越界方向夹到 1…5。
    assert.equal(partsOf(SWITCH_WIDGET_CODES.joystickCross, { direction: 0 })
        .filter(part => part.fill === ACCENT).length, 2, 'direction=0 应夹到 1：一盏灯 + 一个头')
    assert.equal(partsOf(SWITCH_WIDGET_CODES.joystickCross, { direction: 9 })
        .filter(part => part.fill === ACCENT).length, 1, 'direction=9 应夹到 5：只有摇杆头')
})

test('操作开关组三行各自独立，状态文字跟着自己那一路走', () => {
    for (let mask = 0; mask < 8; mask++) {
        const on = [0, 1, 2].map(index => Boolean(mask & (1 << index)))
        const config = { on1: on[0], on2: on[1], on3: on[2] }
        const parts = partsOf(SWITCH_WIDGET_CODES.switchBank, config)
        assert.equal(parts.filter(part => part.fill === ACCENT).length, on.filter(Boolean).length,
            `操作开关组 ${JSON.stringify(config)} 亮起轨道数不对`)
        assert.equal(parts.filter(part => part.fill === GRAY_TRACK).length, 3 - on.filter(Boolean).length)
        // 每路一行：合上是「运行」，断开是「停机」，行与行之间不串状态。
        const states = parts.filter(part => part.text === '运行' || part.text === '停机').map(part => part.text)
        assert.deepEqual(states, on.map(value => (value ? '运行' : '停机')))
        // 三路把手 cx 各自在 108 / 138 之间换位：卡片底色同样是白色，按直径 14 挑出来。
        const handles = parts.filter(part => part.fill === '#ffffff')
            .map(part => centerOf(part)).filter(center => Math.abs(center.width - 14) < 0.01)
        assert.equal(handles.length, 3)
            ;[0, 1, 2].forEach(index => {
                assert.ok(Math.abs(handles[index].x - (on[index] ? 138 : 108)) < 0.01, `第 ${index + 1} 路把手位置不对`)
            })
    }
})

test('42 个图元的默认配色全部解析成合法颜色', () => {
    for (const symbol of catalog) assertPaintResolved(assert, symbol, partsOf(symbol.id))
})

test('默认布局不留文字越界、文字互压或标签压住图形', () => {
    for (const symbol of catalog) {
        assertTextLayout(assert, symbol, partsOf(symbol.id))
        // 标签压在灯珠/触点/把手上会被切掉一截：这条在十字摇杆上真实触发过（下方向灯 y=114…126 压住 y=132 的标签）。
        assertTextClearOfShapes(assert, symbol, partsOf(symbol.id))
    }
    // 开度类图元在两端的文字与把手也不能互相挤压（0 与 100 的读数更窄，不代表更长的 100% 不越界）。
    for (const code of [SWITCH_WIDGET_CODES.slide, SWITCH_WIDGET_CODES.vertical, SWITCH_WIDGET_CODES.percentDial]) {
        for (const percent of [0, 100]) {
            assertTextLayout(assert, byId.get(code), partsOf(code, { percent }))
        }
    }
})

test('参数取反与越界时布局仍然成立（不只是默认值）', () => {
    // 每个图元走三套非默认参数：布尔全取反、数值给大值、数值给负值。
    // 这一层防的是「默认值排得下、换一档就文字出界/互压」这类只在运行态出现的问题。
    for (const symbol of catalog) {
        const flipped = {}
        const large = {}
        const negative = {}
        for (const property of symbol.properties) {
            if (property.kind === 'boolean') flipped[property.key] = !property.default
            if (property.kind === 'number') {
                large[property.key] = property.key === 'bits' ? 255 : property.key === 'percent' ? 100 : 9
                negative[property.key] = -99
            }
        }
        for (const [label, config] of [['布尔取反', flipped], ['数值取大', large], ['数值取负', negative]]) {
            const parts = partsOf(symbol.id, config)
            assertTextLayout(assert, symbol, parts)
            assertTextClearOfShapes(assert, symbol, parts)
            assertPaintResolved(assert, symbol, parts, label)
        }
    }
})

test('开度与档位图元在极值上文字仍不越界', () => {
    // 开度类读数会从「0%」变到「100%」，档位类会从一位数变两位数：宽度变化最大的一批单独验。
    const percentCases = [
        [SWITCH_WIDGET_CODES.slide, 'percent'],
        [SWITCH_WIDGET_CODES.vertical, 'percent'],
        [SWITCH_WIDGET_CODES.percentDial, 'percent'],
        [SWITCH_WIDGET_CODES.percentKnob, 'percent']
    ]
    for (const [code, key] of percentCases) {
        for (const value of [0, 5, 50, 95, 100]) {
            const parts = partsOf(code, { [key]: value })
            assertTextLayout(assert, byId.get(code), parts)
            // 把手走到两端时最容易压住端点标签（档位滑块的第三档就发生过）。
            assertTextClearOfShapes(assert, byId.get(code), parts)
        }
    }
    const stepCases = [
        [SWITCH_WIDGET_CODES.knob, 'position', [1, 9]],
        [SWITCH_WIDGET_CODES.knobScale, 'position', [1, 9]],
        [SWITCH_WIDGET_CODES.rotaryFour, 'position', [1, 4]],
        [SWITCH_WIDGET_CODES.tenKnob, 'position', [1, 10]],
        [SWITCH_WIDGET_CODES.isolator, 'position', [1, 3]],
        [SWITCH_WIDGET_CODES.verticalStep, 'position', [1, 3]],
        [SWITCH_WIDGET_CODES.stepSlide, 'position', [1, 3]]
    ]
    for (const [code, key, values] of stepCases) {
        for (const value of values) {
            const parts = partsOf(code, { [key]: value })
            assertTextLayout(assert, byId.get(code), parts)
            assertTextClearOfShapes(assert, byId.get(code), parts)
        }
    }
})
