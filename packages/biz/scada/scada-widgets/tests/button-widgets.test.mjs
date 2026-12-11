import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { BUTTON_WIDGET_CODES, BUTTON_WIDGETS_PLUGIN } from '../frontend/plugins/button-widgets/index.mjs'
import { assertPaintResolved, assertTextClearOfShapes, assertTextLayout, pathBox } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = BUTTON_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('47 个按钮图元编码唯一，分类、端口与参数声明齐备', () => {
    assert.equal(BUTTON_WIDGETS_PLUGIN.symbols.length, 47)
    assert.equal(new Set(BUTTON_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 47)
    assert.deepEqual(Object.values(BUTTON_WIDGET_CODES).sort(), BUTTON_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of BUTTON_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '按钮')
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
    const success = byId.get(BUTTON_WIDGET_CODES.success)
    const changed = resolveSymbolParts(success, { label: '投运', okColor: '#123456' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '投运'))
    assert.equal(changed.parts[0].fill, '#123456')
    assert.equal(resolveSymbolParts(success, {}).parts[0].fill, '#18a058')
    assert.equal(success.parts[0].fill, '#18a058')
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(BUTTON_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(BUTTON_WIDGET_CODES.emergency, { label: '急停' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(BUTTON_WIDGET_CODES.emergency, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />急停</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(BUTTON_WIDGET_CODES.icon, 'idle', catalog), /viewBox="0 0 40 40"/)
        assert.match(exportSymbolSvg(BUTTON_WIDGET_CODES.toolBar, 'idle', catalog), /viewBox="0 0 320 38"/)
    } finally {
        unregisterPlugin(BUTTON_WIDGETS_PLUGIN.id)
    }
})

test('双态按钮与复选按钮由布尔值切换底色和文字', () => {
    for (const [code, onKey, onText, offText, onFill, offStroke] of [
        [BUTTON_WIDGET_CODES.toggle, 'pressed', '远程', '就地', '#2f7cf6', '#e4e7ed'],
        [BUTTON_WIDGET_CODES.checkbox, 'checked', '包含已停用', null, '#2f7cf6', '#e4e7ed']
    ]) {
        const symbol = byId.get(code)
        const on = resolveSymbolParts(symbol, { [onKey]: true })
        const off = resolveSymbolParts(symbol, { [onKey]: false })
        assert.equal(on.failed, false)
        assert.equal(off.failed, false)
        assert.ok(on.parts.some(part => part.fill === onFill), `${code} 按下态缺少强调色底`)
        assert.ok(on.parts.some(part => part.text === onText), `${code} 按下态缺少文字`)
        assert.ok(off.parts.some(part => part.stroke === offStroke), `${code} 弹起态缺少描边`)
        if (offText) assert.ok(off.parts.some(part => part.text === offText), `${code} 弹起态文字不对`)
    }
    // 复选按钮：未选中时不能残留对勾（对勾是白色描边的那条路径）。
    const checkbox = byId.get(BUTTON_WIDGET_CODES.checkbox)
    const unchecked = resolveSymbolParts(checkbox, { checked: false })
    assert.equal(unchecked.parts.filter(part => part.stroke === 'accentColor' && part.strokeWidth === 1.6).length, 0)
})

test('分段按钮与工具条的当前项只高亮一处，且图标各就各位', () => {
    const segmented = byId.get(BUTTON_WIDGET_CODES.segmented)
    for (const active of [1, 2, 3]) {
        const { parts } = resolveSymbolParts(segmented, { active })
        const fills = parts.filter(part => part.fill === '#2f7cf6' && part.text === undefined)
        assert.equal(fills.length, 1, `分段按钮第 ${active} 段应只有一块实心底`)
        const box = pathBox(fills[0].d)
        const text = parts.find(part => part.fontSize === 10 && part.fill === '#ffffff')
        assert.ok(text, `分段按钮第 ${active} 段缺少白色文字`)
        assert.ok((box.minX + box.maxX) / 2 - text.x < 40, `第 ${active} 段实心底与文字不在同一段`)
        // 三段宽度应大致相等（±2），避免某段被挤扁。
        assert.ok(Math.abs((box.maxX - box.minX) - 79) <= 2, `第 ${active} 段宽度异常：${box.maxX - box.minX}`)
    }

    // 工具条：七枚图标各占一格 —— 先把「格子底板」按几何挑出来（30×26、1px 描边），
    // 剩下的是图标笔画；每个图标必须整块落在自己那一格里，且每格都不能空。
    const bar = byId.get(BUTTON_WIDGET_CODES.toolBar)
    const { parts } = resolveSymbolParts(bar, {})
    const boxes = parts.filter(part => part.d).map(part => ({ part, box: pathBox(part.d) }))
    const isSlot = ({ box }) =>
        Math.abs(box.maxX - box.minX - 30) < 0.01 && Math.abs(box.maxY - box.minY - 26) < 0.01
    const slots = boxes.filter(isSlot).map(({ box }) => box).sort((a, b) => a.minX - b.minX)
    assert.equal(slots.length, 7, `工具条应有 7 个格子，实际 ${slots.length}`)
    // 图标笔画：剔除整块底板与 0 宽的分隔线，剩下的都是落在格子里的图标。
    const glyphs = boxes
        .filter(item => !isSlot(item))
        .map(item => item.box)
        .filter(box => box.maxX - box.minX > 0.5 && box.maxX - box.minX < 32 && box.maxY - box.minY < 30)
    assert.ok(glyphs.length >= 7, `工具条图标笔画过少：${glyphs.length}`)
    for (const [index, slot] of slots.entries()) {
        const inside = glyphs.filter(box => box.minX >= slot.minX - 0.5 && box.maxX <= slot.maxX + 0.5)
        assert.ok(inside.length >= 1, `工具条第 ${index + 1} 格（x=${slot.minX}）里没有图标`)
    }
    // 反向：每枚图标都得有自己的格子，不能两枚图标挤在同一格或落到格子外。
    for (const box of glyphs) {
        const owner = slots.filter(slot => box.minX >= slot.minX - 0.5 && box.maxX <= slot.maxX + 0.5)
        assert.equal(owner.length, 1, `工具条图标（x=${box.minX}…${box.maxX}）不属于任何单格`)
    }
})

test('步进按钮与下拉按钮的分区不越界，计数气泡包住数字', () => {
    const stepper = byId.get(BUTTON_WIDGET_CODES.stepper)
    const { parts } = resolveSymbolParts(stepper, { value: '128.5' })
    const boxes = parts.filter(part => part.stroke === '#e4e7ed').map(part => pathBox(part.d)).sort((a, b) => a.minX - b.minX)
    assert.equal(boxes.length, 3, '步进按钮应有三段')
    assert.ok(boxes[0].maxX <= boxes[1].minX + 0.001 && boxes[1].maxX <= boxes[2].minX + 0.001, '步进按钮三段有重叠')
    for (const box of boxes) assert.ok(box.minX >= 0 && box.maxX <= stepper.width)

    const badge = byId.get(BUTTON_WIDGET_CODES.badge)
    const badgeParts = resolveSymbolParts(badge, { countText: '12' }).parts
    const bubble = badgeParts.filter(part => part.fill === '#e74c3c').map(part => pathBox(part.d))[0]
    const count = badgeParts.find(part => part.text === '12')
    assert.ok(count, '计数气泡缺少数字')
    const countWidth = estimateWidth('12', count.fontSize)
    assert.ok(count.x - countWidth / 2 >= bubble.minX && count.x + countWidth / 2 <= bubble.maxX + 0.5,
        '计数数字超出气泡')
})

test('电源按钮的通断两态只换底色与文案，圆弧永远不穿过顶部缺口', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.power)
    const on = resolveSymbolParts(symbol, { on: true })
    const off = resolveSymbolParts(symbol, { on: false })
    assert.equal(on.failed, false)
    assert.equal(off.failed, false)
    const disc = (parts) => parts.find(part => part.d && part.fill !== 'none' && part.strokeWidth === 2)
    assert.equal(disc(on.parts).fill, '#18a058')
    assert.equal(disc(off.parts).fill, '#3f4650')
    assert.ok(on.parts.some(part => part.text === '启动'))
    assert.ok(off.parts.some(part => part.text === '停止'))

    // 缺口开在顶部：弧必须整块落在圆盘内（minX≈22、maxY≈56），
    // sweep 写反时会从缺口穿出去，包围盒的 minY 变成负数。
    for (const { parts } of [on, off]) {
        const arc = parts.find(part => part.d && part.d.includes('A 20 20') && part.strokeWidth === 2.8)
        assert.ok(arc, '电源按钮缺少电源符号弧')
        const box = pathBox(arc.d)
        assert.ok(box.minY >= 17 && box.maxY <= 57, `电源弧跑出圆盘：y=${box.minY}…${box.maxY}`)
        assert.ok(box.minX >= 21 && box.maxX <= 63, `电源弧左右越界：x=${box.minX}…${box.maxX}`)
    }
})

test('启停按钮同一时刻只有一枚实心可点', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.startStop)
    for (const running of [true, false]) {
        const { parts, failed } = resolveSymbolParts(symbol, { running })
        assert.equal(failed, false)
        const plates = parts.filter(part => part.d && part.strokeWidth === 1).sort((a, b) => pathBox(a.d).minY - pathBox(b.d).minY)
        assert.equal(plates.length, 2, '启停按钮应是上下两块底板')
        const hot = plates.filter(part => part.fill !== '#f5f7fa')
        assert.equal(hot.length, 1, `running=${running} 时应有且只有一枚实心`)
        const cool = plates.filter(part => part.fill === '#f5f7fa')
        assert.equal(cool.length, 1, `running=${running} 时另一枚应退成浅灰`)
        // 运行中「停止」实心、停机时「启动」实心：上方板（启动）与下方板（停止）谁是热的要对上。
        const top = pathBox(plates[0].d)
        const bottom = pathBox(plates[1].d)
        assert.ok(top.maxY <= bottom.minY, '启停两块底板重叠')
        const hotIsTop = pathBox(hot[0].d).minY < bottom.minY
        assert.equal(hotIsTop, !running, `running=${running} 时高亮的那一枚反了`)
    }
})

test('带灯按钮整块罩体随灯色点亮，灯珠必须在罩体内且熄灭时不留亮色', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.illuminated)
    const lit = resolveSymbolParts(symbol, { lit: true })
    const dark = resolveSymbolParts(symbol, { lit: false })
    assert.equal(lit.failed, false)
    assert.equal(dark.failed, false)
    assert.equal(lit.parts[0].fill, '#2fd07a', '点亮态罩体应与灯色同源')
    assert.equal(dark.parts[0].fill, '#ffffff', '熄灭态罩体应回到背景色')
    const lamp = (parts) => parts.find(part => part.d && part.strokeWidth === 1.4)
    const litLamp = lamp(lit.parts)
    assert.ok(litLamp, '带灯按钮缺少灯珠')
    assert.equal(litLamp.fill, '#ffffff', '点亮的罩体上灯珠应是白色透镜')
    assert.equal(lamp(dark.parts).fill, '#c8c9cc', '熄灯后灯珠应退成灰')
    // 灯珠必须落在罩体内：漂到按钮外面就会被看成两枚独立图元。
    const box = pathBox(litLamp.d)
    assert.ok(box.minX > 4 && box.maxX < symbol.width - 4, `灯珠越出罩体：x=${box.minX}…${box.maxX}`)
    assert.ok(box.minY > 4 && box.maxY < symbol.height - 4, `灯珠越出罩体：y=${box.minY}…${box.maxY}`)
    // 文字也不能被灯珠压住。
    const textPart = lit.parts.find(part => part.text)
    const textWidth = estimateWidth(textPart.text, textPart.fontSize)
    assert.ok(textPart.x + textWidth / 2 < box.minX - 4, '按钮文字贴到灯珠')
    assert.ok(lit.parts.some(part => part.text && part.fill === '#ffffff'))
    assert.ok(dark.parts.some(part => part.text && part.fill === '#303133'))
})

test('长按确认的进度条宽度随 percent 线性增长并夹在 0…100', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.hold)
    const bar = (percent) => {
        const { parts, failed } = resolveSymbolParts(symbol, { percent })
        assert.equal(failed, false, `percent=${percent} 求值失败`)
        const progress = parts.find(part => part.fill === '#2fd07a')
        assert.ok(progress, `percent=${percent} 缺少进度条`)
        return pathBox(progress.d)
    }
    const zero = bar(0)
    assert.ok(zero.maxX - zero.minX <= 0.001, '进度 0 时不应留残影')
    for (const [percent, expected] of [[25, 33.5], [50, 67], [100, 134]]) {
        const box = bar(percent)
        const width = box.maxX - box.minX
        assert.ok(Math.abs(width - expected) <= 0.1, `percent=${percent} 进度宽 ${width}，应为 ${expected}`)
        assert.ok(box.minY >= 28 && box.maxY <= 35, '进度条应贴在按钮底部内侧')
    }
    // 越界值只夹取，不把进度条画到按钮外。
    const over = bar(150)
    const negative = bar(-20)
    assert.ok(over.maxX <= symbol.width && negative.maxX - negative.minX <= 0.001, '越界 percent 未被夹取')
})

test('三态切换按钮任一段高亮时实心块与底部指示条同段、三段等宽', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.threeState)
    const inner = symbol.width - 4
    const cellWidth = inner / 3
    const seen = []
    for (const active of [1, 2, 3]) {
        const { parts, failed } = resolveSymbolParts(symbol, { active })
        assert.equal(failed, false)
        const solids = parts.filter(part => part.d && part.fill === '#2f7cf6')
        assert.equal(solids.length, 1, `active=${active} 应只有一块实心底`)
        const box = pathBox(solids[0].d)
        assert.ok(Math.abs(box.maxX - box.minX - cellWidth) <= 0.1, `第 ${active} 段宽度 ${box.maxX - box.minX}，应约为 ${cellWidth}`)
        assert.ok(Math.abs(box.minX - (2 + (active - 1) * cellWidth)) <= 0.1, `第 ${active} 段起点偏移`)
        seen.push(box)

        // 背景底也是 #ffffff，按几何把「细条」挑出来（高 3、贴底），不能按颜色一刀切。
        const bars = parts.filter(part => {
            if (!part.d || part.fill !== '#ffffff') return false
            const barBox = pathBox(part.d)
            return Math.abs(barBox.maxY - barBox.minY - 3) < 0.01
        })
        assert.equal(bars.length, 1, `active=${active} 应只有一条指示条`)
        const barBox = pathBox(bars[0].d)
        assert.ok(barBox.minX > box.minX && barBox.maxX < box.maxX, `第 ${active} 段指示条跑出实心块`)
        assert.ok(Math.abs((barBox.minX + barBox.maxX) / 2 - (box.minX + box.maxX) / 2) <= 0.1, `第 ${active} 段指示条没居中`)

        // 当前段的文字必须是白色，其余两段是深色 —— 三者都要各就各位。
        const texts = parts.filter(part => part.text)
        assert.equal(texts.length, 3, '三态按钮应有三段文字')
        for (const textPart of texts) {
            const inCell = textPart.x > box.minX && textPart.x < box.maxX
            assert.equal(textPart.fill, inCell ? '#ffffff' : '#303133', `第 ${active} 段文字配色不对：${textPart.text}`)
        }
    }
    // 三段首尾相接且等宽，拼接处不能留缝或重叠。
    for (let index = 1; index < seen.length; index++) {
        assert.ok(Math.abs(seen[index].minX - seen[index - 1].maxX) <= 0.1, '三态按钮三段之间有缝或重叠')
    }
    // 越界序号等于无高亮，不会残留上一段。
    for (const active of [0, 4, -1]) {
        const { parts } = resolveSymbolParts(symbol, { active })
        assert.equal(parts.filter(part => part.d && part.fill === '#2f7cf6').length, 0, `active=${active} 不应有高亮段`)
        assert.equal(parts.filter(part => part.d && part.fill === '#ffffff' && Math.abs(pathBox(part.d).maxY - pathBox(part.d).minY - 3) < 0.01).length, 0,
            `active=${active} 不应有指示条`)
    }
})

test('双联切换与递交按钮的布尔态只切换一处实心与文案', () => {
    const pair = byId.get(BUTTON_WIDGET_CODES.togglePair)
    for (const remote of [true, false]) {
        const { parts, failed } = resolveSymbolParts(pair, { remote })
        assert.equal(failed, false)
        const solids = parts.filter(part => part.d && part.fill === '#2f7cf6')
        assert.equal(solids.length, 1, `remote=${remote} 时应有且只有一枚实心`)
        const box = pathBox(solids[0].d)
        const localHalf = box.maxX <= pair.width / 2
        assert.equal(localHalf, !remote, `remote=${remote} 时实心的那一枚反了`)
        for (const textPart of parts.filter(part => part.text)) {
            const inSolid = textPart.x > box.minX && textPart.x < box.maxX
            assert.equal(textPart.fill, inSolid ? '#ffffff' : '#303133', `remote=${remote} 文字配色不对：${textPart.text}`)
        }
    }

    const submit = byId.get(BUTTON_WIDGET_CODES.submit)
    const idle = resolveSymbolParts(submit, { submitted: false })
    const done = resolveSymbolParts(submit, { submitted: true })
    assert.equal(idle.parts[0].fill, '#2f7cf6')
    assert.equal(done.parts[0].fill, '#18a058')
    assert.ok(idle.parts.some(part => part.text === '提交'))
    assert.ok(done.parts.some(part => part.text === '已提交'))
    // 两态的对勾都在，只是底色不同：换色不能顺手删掉图标。
    assert.equal(idle.parts.filter(part => part.d && part.strokeWidth === 2).length, 1)
    assert.equal(done.parts.filter(part => part.d && part.strokeWidth === 2).length, 1)
})

test('保持按钮的锁梁在锁定态合上、解锁态留缺口', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.latch)
    const shackle = (locked) => {
        const { parts, failed } = resolveSymbolParts(symbol, { locked })
        assert.equal(failed, false)
        assert.equal(parts[0].fill, locked ? '#2f7cf6' : '#ffffff', `locked=${locked} 底板配色不对`)
        const strokes = parts.filter(part => part.d && part.strokeWidth === 1.4)
        assert.equal(strokes.length, 1, `locked=${locked} 应只有一条锁梁`)
        return { part: strokes[0], box: pathBox(strokes[0].d) }
    }
    const closed = shackle(true)
    const open = shackle(false)
    assert.equal(closed.part.stroke, '#ffffff')
    assert.equal(open.part.stroke, '#909399')
    // 两态的包围盒一模一样（左腿都从 y=21 起、顶弧都到 y=12），差别只在右腿：
    // 合上是 U 形，最后一段回到锁体顶边（`V 21`）；开口到弧顶就断了。只能按路径尾巴判。
    assert.match(closed.part.d, /V 21\s*$/, '锁定态锁梁没有合上（缺右腿）')
    assert.doesNotMatch(open.part.d, /V 21/, '解锁态锁梁不该落下右腿')
    assert.ok(Math.abs(closed.box.minY - open.box.minY) <= 0.1, '两态锁梁顶部高度不该变')
    assert.ok(closed.box.maxX > open.box.maxX - 0.1, '两态锁梁右端位置不该差太多')
})

test('二次确认按钮切段后文字换位，取消文案保持白色', () => {
    const symbol = byId.get(BUTTON_WIDGET_CODES.confirm)
    const idle = resolveSymbolParts(symbol, { confirming: false })
    const ask = resolveSymbolParts(symbol, { confirming: true })
    assert.equal(idle.failed, false)
    assert.equal(ask.failed, false)
    assert.equal(idle.parts.filter(part => part.text).length, 1, '常态只保留一枚按钮文案')
    assert.equal(idle.parts.filter(part => part.d && part.strokeWidth === 1.2).length, 0, '常态不该有分隔线')
    const label = idle.parts.find(part => part.text === '删除记录')
    assert.ok(label.x > symbol.width / 2 - 10, '常态文案应居中')

    const texts = ask.parts.filter(part => part.text)
    assert.equal(texts.length, 2, '确认态应切成确认 / 取消两段')
    assert.equal(ask.parts.filter(part => part.d && part.strokeWidth === 1.2).length, 1, '确认态缺少分隔线')
    const confirmText = texts.find(part => part.text === '确认')
    const cancelText = texts.find(part => part.text === '取消')
    // 红底上的深色文字等于看不见：两段都必须是白色。
    assert.equal(confirmText.fill, '#ffffff')
    assert.equal(cancelText.fill, '#ffffff')
    // 两段各自落在分隔线两侧，且都留出边距。
    const separator = ask.parts.find(part => part.d && part.strokeWidth === 1.2)
    const separatorX = pathBox(separator.d).minX
    assert.ok(confirmText.x < separatorX - 20 && cancelText.x > separatorX + 20, '确认态两段文字跨在分隔线上')
    const half = (symbol.width - separatorX) / 2
    const cancelWidth = estimateWidth('取消', cancelText.fontSize)
    assert.ok(Math.abs(cancelText.x - (separatorX + half)) <= 6, '取消文字没有落在右半段中央')
    assert.ok(cancelText.x + cancelWidth / 2 <= symbol.width - 6, '取消文字贴到右边界')
})

test('图标按钮组四格各一枚图标，虚线新增按钮的框由短线段拼成', () => {
    const cluster = byId.get(BUTTON_WIDGET_CODES.iconCluster)
    const { parts } = resolveSymbolParts(cluster, {})
    const cells = parts
        .filter(part => part.d)
        .map(part => ({ part, box: pathBox(part.d) }))
        .filter(({ box }) => Math.abs(box.maxX - box.minX - 40) < 0.01 && Math.abs(box.maxY - box.minY - 36) < 0.01)
        .map(({ box }) => box)
        .sort((a, b) => a.minX - b.minX)
    assert.equal(cells.length, 4, `图标按钮组应有 4 个格子，实际 ${cells.length}`)
    const glyphs = parts
        .filter(part => part.d && part.fill === 'none')
        .map(part => ({ part, box: pathBox(part.d) }))
        .filter(({ box }) => box.maxX > box.minX && box.maxX - box.minX < 20)
    assert.equal(glyphs.length, 4, `图标按钮组应有 4 枚图标，实际 ${glyphs.length}`)
    for (const { box } of glyphs) {
        const owner = cells.filter(cell => box.minX > cell.minX && box.maxX < cell.maxX)
        assert.equal(owner.length, 1, `图标（x=${box.minX}…${box.maxX}）没有落在唯一一格里`)
    }
    // 第一格是强调色加号，第四格是危险色垃圾桶：两枚各有自己的颜色，不能串色。
    assert.ok(glyphs.some(({ part }) => part.stroke === '#2f7cf6'))
    assert.ok(glyphs.some(({ part }) => part.stroke === '#e74c3c'))

    const dashed = byId.get(BUTTON_WIDGET_CODES.dashedAdd)
    const dashedParts = resolveSymbolParts(dashed, {}).parts
    const frame = dashedParts.filter(part => part.d && part.fill === 'none' && part.stroke === '#e4e7ed')
    assert.ok(frame.length >= 40, `虚线框段数过少：${frame.length}`)
    // 每段都要贴在内框上（横段 y 等于 1 或 h-1，竖段 x 等于 1 或 w-1），且段长不超过 dash+gap。
    for (const part of frame) {
        const box = pathBox(part.d)
        const horizontal = Math.abs(box.maxY - box.minY) < 0.01
        const vertical = Math.abs(box.maxX - box.minX) < 0.01
        assert.ok(horizontal || vertical, `虚线框出现斜段：${part.d}`)
        if (horizontal) assert.ok([1, dashed.height - 1].some(y => Math.abs(box.minY - y) < 0.01), '横段没贴在内框上')
        else assert.ok([1, dashed.width - 1].some(x => Math.abs(box.minX - x) < 0.01), '竖段没贴在内框上')
        assert.ok(Math.max(box.maxX - box.minX, box.maxY - box.minY) <= 6.01, '虚线单段过长')
    }
})

test('播放控制的上一/下一、刷新与复位的图标各自成形且互不压字', () => {
    const media = byId.get(BUTTON_WIDGET_CODES.media)
    const { parts } = resolveSymbolParts(media, {})
    const stroked = parts.filter(part => part.d && part.fill === 'none' && part.strokeWidth === 1.8)
    assert.equal(stroked.length, 2, '播放控制组应有「上一」「下一」两条竖线')
    const bars = stroked.map(part => pathBox(part.d)).sort((a, b) => a.minX - b.minX)
    const triangles = parts.filter(part => part.d && part.fill === '#303133').map(part => pathBox(part.d)).sort((a, b) => a.minX - b.minX)
    assert.equal(triangles.length, 2, '播放控制组应有「上一」「下一」两个实心三角')
    // 左侧是「竖线在左、三角朝左」；竖线与三角之间必须留缝，压上去就成了一笔乱码。
    assert.ok(bars[0].maxX <= triangles[0].minX + 0.01, '「上一」竖线压到三角上')
    assert.ok(triangles[0].maxX < bars[1].minX, '「上一」三角越过了「下一」的竖线')
    // 右侧镜像：竖线在最右，三角在它左边。
    assert.ok(bars[1].minX >= triangles[1].maxX - 0.01, '「下一」竖线跑到三角左边')
    for (const box of [...bars, ...triangles]) {
        assert.ok(box.minX >= 0 && box.maxX <= media.width, '播放控制组图标越出图元')
    }

    // 刷新是「弧 + 箭头」：必须真有一段弧，并且箭头是实心的（单笔画勾在 16px 高时会缩成一点）。
    const refresh = byId.get(BUTTON_WIDGET_CODES.refresh)
    const refreshParts = resolveSymbolParts(refresh, {}).parts
    const arc = refreshParts.find(part => part.d && part.d.includes('A 6.5 6.5') && part.fill === 'none')
    assert.ok(arc, '刷新按钮缺少圆弧')
    const arrow = refreshParts.find(part => part.d && part.fill === '#2f7cf6' && pathBox(part.d).maxX < 40)
    assert.ok(arrow, '刷新按钮缺少实心箭头')
    const arcBox = pathBox(arc.d)
    const arrowBox = pathBox(arrow.d)
    assert.ok(arrowBox.minX >= arcBox.minX - 1 && arrowBox.maxX <= arcBox.maxX + 3, '刷新箭头没有落在圆弧缺口处')

    // 复位不能也画成旋转箭头：它必须是「起点竖线 + 左箭头」，且完全不含弧。
    const reset = byId.get(BUTTON_WIDGET_CODES.reset)
    const resetParts = resolveSymbolParts(reset, {}).parts
    const icons = resetParts.filter(part => part.d && part.fill === 'none' && part.strokeWidth === 1.8)
    assert.equal(icons.length, 2, '复位按钮应是竖线 + 箭头两笔')
    for (const part of icons) assert.doesNotMatch(String(part.d), /[Aa]/, '复位按钮不该出现圆弧（那是刷新）')
    const arrowHead = icons.find(part => String(part.d).includes('H 22'))
    assert.ok(arrowHead, '复位按钮缺少指向左的箭头')
    assert.ok(pathBox(arrowHead.d).maxX < 40, '复位箭头压到文字区')

    // 三者的图标都留在自己左侧的图标区，不侵入文字。
    for (const symbol of [refresh, reset]) {
        const { parts: symbolParts } = resolveSymbolParts(symbol, {})
        for (const textPart of symbolParts.filter(part => part.text)) {
            const left = textPart.x - estimateWidth(textPart.text, textPart.fontSize) / 2
            assert.ok(left > 40, `${symbol.id} 的文字贴到左侧图标`)
        }
    }
})

test('参数取反与数值越界后整族仍能求值、文字不越界、颜色全部落地', () => {
    for (const symbol of catalog) {
        const cases = [{ name: '默认', cfg: {} }]
        for (const property of symbol.properties) {
            if (property.kind === 'boolean') cases.push({ name: `${property.key}=取反`, cfg: { [property.key]: !property.default } })
            if (property.kind === 'number') {
                cases.push({ name: `${property.key}=100`, cfg: { [property.key]: 100 } })
                cases.push({ name: `${property.key}=-20`, cfg: { [property.key]: -20 } })
                cases.push({ name: `${property.key}=9`, cfg: { [property.key]: 9 } })
            }
        }
        const booleans = symbol.properties.filter(property => property.kind === 'boolean')
        const numbers = symbol.properties.filter(property => property.kind === 'number')
        if (booleans.length + numbers.length > 1) {
            const cfg = {}
            for (const property of booleans) cfg[property.key] = !property.default
            for (const property of numbers) cfg[property.key] = 50
            cases.push({ name: '全部取反/取中', cfg })
        }
        for (const { name, cfg } of cases) {
            const resolved = resolveSymbolParts(symbol, cfg)
            assert.equal(resolved.failed, false, `${symbol.id}（${name}）求值失败`)
            assertTextLayout(assert, symbol, resolved.parts)
            assertTextClearOfShapes(assert, symbol, resolved.parts)
            assertPaintResolved(assert, symbol, resolved.parts, name)
        }
    }
})

test('默认布局不留文字越界、文字互压或标签压住图形', () => {
    for (const symbol of catalog) {
        const { parts } = resolveSymbolParts(symbol, {})
        assertTextLayout(assert, symbol, parts)
        assertTextClearOfShapes(assert, symbol, parts)
        assertPaintResolved(assert, symbol, parts)
    }
})

// 文字宽度按「全角 1em、半角 0.56em」估算：只给「数字是否塞得进气泡」这类局部断言用。
const estimateWidth = (content, size) =>
    [...String(content)].reduce((sum, char) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? 1 : 0.56) * size, 0)
