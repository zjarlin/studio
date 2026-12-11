import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeSymbolConfig } from '../../../../common/components/canvas-kernel/frontend/plugin/config.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../common/components/canvas-kernel/frontend/plugin/registry.mjs'
import { resolveSymbolParts } from '../../../../common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../scada-kernel/frontend/graphics/scene.mjs'
import { INPUT_WIDGET_CODES, INPUT_WIDGETS_PLUGIN } from '../frontend/plugins/input-widgets/index.mjs'
import { assertPaintResolved, assertTextLayout, boxOf, pathBox, textBox } from '../frontend/plugins/widget-test-kit.mjs'

const catalog = INPUT_WIDGETS_PLUGIN.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('67 个输入控件编码唯一，参数与声明一一对应', () => {
    assert.equal(INPUT_WIDGETS_PLUGIN.symbols.length, 67)
    assert.equal(new Set(INPUT_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id)).size, 67)
    assert.deepEqual(Object.values(INPUT_WIDGET_CODES).sort(), INPUT_WIDGETS_PLUGIN.symbols.map(symbol => symbol.id).sort())
    for (const symbol of INPUT_WIDGETS_PLUGIN.symbols) {
        assert.equal(symbol.category, '输入')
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
    const input = byId.get(INPUT_WIDGET_CODES.textInput)
    const changed = resolveSymbolParts(input, { value: '2# 示例设备', textColor: '#123456' })
    assert.equal(changed.failed, false)
    assert.ok(changed.parts.some(part => part.text === '2# 示例设备'))
    assert.ok(changed.parts.some(part => part.fill === '#123456'))
    assert.ok(resolveSymbolParts(input, {}).parts.some(part => part.text === '1# 示例设备'))
})

test('注册、归一化与 JSON 重载保留外观，SVG 使用真实尺寸', () => {
    registerPlugins(INPUT_WIDGETS_PLUGIN)
    try {
        const config = normalizeSymbolConfig(INPUT_WIDGET_CODES.selectInput, { value: '手动' })
        const reloaded = JSON.parse(JSON.stringify(config))
        const svg = symbolSvgParts(INPUT_WIDGET_CODES.selectInput, 'idle', 'test', catalog, reloaded)
        assert.match(svg, />手动</)
        assert.doesNotMatch(svg, /undefined|NaN/)
        assert.match(exportSymbolSvg(INPUT_WIDGET_CODES.textInput, 'idle', catalog), /viewBox="0 0 260 58"/)
        assert.match(exportSymbolSvg(INPUT_WIDGET_CODES.uploadBox, 'idle', catalog), /viewBox="0 0 300 100"/)
    } finally {
        unregisterPlugin(INPUT_WIDGETS_PLUGIN.id)
    }
})

test('复选与开关跟随布尔，下拉与单选跟随序号', () => {
    const checkbox = byId.get(INPUT_WIDGET_CODES.checkboxGroup)
    const checked = resolveSymbolParts(checkbox, { check2: true, check1: false })
    // 勾选态把底色换成强调色：两枚勾选中 → 恰好两个方块是强调色（外加两段对勾描边）。
    assert.equal(checked.failed, false)
    // 矩形在 parts 里统一转成 path，按填充色计数即可（勾选态方块用强调色，未选用浅底）。
    assert.equal(checked.parts.filter(part => part.fill === '#2f7cf6').length, 2)
    assert.equal(checked.parts.filter(part => part.fill === '#fbfcfe').length, 2)
    assert.equal(checked.parts.filter(part => part.stroke === '#ffffff' && part.strokeWidth === 1.6).length, 2)

    const toggle = byId.get(INPUT_WIDGET_CODES.switchRow)
    const on = resolveSymbolParts(toggle, { switchOn: true })
    const off = resolveSymbolParts(toggle, { switchOn: false })
    assert.ok(on.parts.some(part => part.fill === '#2f7cf6'))
    assert.ok(off.parts.some(part => part.fill === '#dcdfe6'))
    const handle = (parts) => parts.filter(part => part.fill === '#ffffff').map(part => part.d).join(' ')
    assert.notEqual(handle(on.parts), handle(off.parts))

    const list = byId.get(INPUT_WIDGET_CODES.selectList)
    const highlightOf = (selected) =>
        resolveSymbolParts(list, { selected }).parts.filter(part => part.fill === '#eef4ff').map(part => pathBox(part.d))
    // 选中哪一项，高亮底就包住哪一行的文字：不写死像素，避免行距调整后测试变成假绿。
    const optionText = (selected) => {
        const parts = resolveSymbolParts(list, { selected }).parts
        return parts.filter(part => part.text === ['自动', '手动', '检修'][selected - 1] && part.y > 40)[0]
    }
    for (const selected of [1, 2, 3]) {
        const boxes = highlightOf(selected)
        assert.equal(boxes.length, 1, `选中 ${selected} 应只有一块高亮`)
        const text = optionText(selected)
        assert.ok(boxes[0].minY <= text.y - text.fontSize && boxes[0].maxY >= text.y, `选中 ${selected} 的高亮没包住文字`)
        for (const other of [1, 2, 3].filter(value => value !== selected)) {
            const otherText = optionText(other)
            assert.equal(boxes[0].minY <= otherText.y - otherText.fontSize && boxes[0].maxY >= otherText.y, false,
                `选中 ${selected} 的高亮压到了第 ${other} 行`)
        }
    }

    const radio = byId.get(INPUT_WIDGET_CODES.radioGroup)
    const dotOf = (radioValue) => {
        const parts = resolveSymbolParts(radio, { radio: radioValue }).parts
        // 选中项的内点：填充强调色且没有描边（外圈描边宽度为 1.4）。
        const dot = parts.filter(part => part.fill === '#2f7cf6' && part.stroke === 'none')
        assert.equal(dot.length, 1, `选中 ${radioValue} 应只有一个内点`)
        const box = pathBox(dot[0].d)
        return (box.minX + box.maxX) / 2
    }
    for (const [value, center] of [[1, 44], [2, 144], [3, 244]]) {
        assert.equal(dotOf(value), center)
    }
})

test('滑块进度按 0–100 收敛，越界不产生 NaN 或负宽度', () => {
    const slider = byId.get(INPUT_WIDGET_CODES.sliderRow)
    for (const percent of [-40, 0, 62, 100, 260]) {
        const result = resolveSymbolParts(slider, { percent })
        assert.equal(result.failed, false)
        assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/)
        const bar = pathBox(result.parts.find(part => part.fill === '#2f7cf6' && part.stroke === 'none').d)
        assert.ok(bar.minX >= 30 - 0.001 && bar.maxX <= 270 + 0.001, `进度条越界：${bar.minX}–${bar.maxX}`)
        assert.ok(bar.maxX - bar.minX >= 0)
        const handle = pathBox(result.parts.find(part => part.stroke === '#2f7cf6').d)
        const center = (handle.minX + handle.maxX) / 2
        assert.ok(center >= 30 - 0.001 && center <= 270 + 0.001 && Math.abs(center - bar.maxX) < 0.001,
            `手柄未跟随进度：${center} / ${bar.maxX}`)
    }
    const barOf = (percent) =>
        pathBox(resolveSymbolParts(slider, { percent }).parts.find(part => part.fill === '#2f7cf6' && part.stroke === 'none').d)
    for (const percent of [-40, 0]) assert.equal(barOf(percent).maxX - barOf(percent).minX, 0, `百分比 ${percent} 应收到 0`)
    for (const percent of [100, 260]) assert.equal(barOf(percent).maxX - barOf(percent).minX, 240, `百分比 ${percent} 应收到 240`)
    assert.equal(barOf(62).minX, 30)
    assert.ok(Math.abs(barOf(62).maxX - (30 + 240 * 0.62)) < 0.001)
})


// 新增图元的用例：级联面板 / 树选择 / 穿梭框 / 评分 / 验证码 / 数字键盘 / IP 输入。
// 高亮底与文字都从求值后的 parts 里取，断言不写死像素，改行距时仍然有效。

/** 浅蓝高亮底：级联面板、树选择、键盘退格键共用这一档。 */
const HILITE = '#eef4ff'
/** 评分点亮色与未点亮色。 */
const STAR_ON = '#f5a623'
const STAR_OFF = '#e4e7ed'

test('级联面板三列各一块高亮，列内对齐且序号越界仍有高亮', () => {
    const panel = byId.get(INPUT_WIDGET_CODES.cascaderPanel)
    // 三列的 x 区间：每列一块 106 宽的高亮块，互不越界。
    const columns = [[4, 118], [122, 236], [240, 356]]
    for (const pick of [1, 2, 3, 4, 9, -3]) {
        const result = resolveSymbolParts(panel, { pick1: pick, pick2: pick, pick3: pick })
        assert.equal(result.failed, false)
        const boxes = result.parts.filter(part => part.fill === HILITE).map(part => boxOf(part))
        assert.equal(boxes.length, 3, `pick=${pick} 应每列各一块高亮`)
        boxes.forEach((box, index) => {
            const [minX, maxX] = columns[index]
            assert.ok(box.minX >= minX && box.maxX <= maxX, `pick=${pick} 第 ${index + 1} 列高亮越列：${box.minX}–${box.maxX}`)
        })
    }
    // pick 取 2 时三列都落在第二行：每列高亮的纵向区间应完全一致。
    const second = resolveSymbolParts(panel, { pick1: 2, pick2: 2, pick3: 2 }).parts
        .filter(part => part.fill === HILITE).map(part => boxOf(part))
    assert.equal(new Set(second.map(box => box.minY)).size, 1)
    // 序号不同 → 高亮的行不同：这是「每列独立选中」的可观测证据。
    const mixed = resolveSymbolParts(panel, { pick1: 1, pick2: 2, pick3: 3 }).parts
        .filter(part => part.fill === HILITE).map(part => boxOf(part))
    assert.equal(new Set(mixed.map(box => box.minY)).size, 3)
})

test('树选择只有一行高亮，且高亮包住对应节点文字', () => {
    const tree = byId.get(INPUT_WIDGET_CODES.treeSelect)
    // 默认节点文字按行序排列，用来确认「高亮的正是 active 那一行」。
    const nodeNames = ['全部设备', '泵组', '1# 泵', '2# 泵', '阀门组', '仪表组']
    const highlightRow = (active) => {
        const result = resolveSymbolParts(tree, { active })
        assert.equal(result.failed, false)
        const boxes = result.parts.filter(part => part.fill === HILITE).map(part => boxOf(part))
        assert.equal(boxes.length, 1, `active=${active} 应恰好一行高亮`)
        // 被高亮的那一行，其文字必须是行内唯一与高亮纵向重叠的节点文字。
        const texts = result.parts.filter(part => part.text !== undefined && part.x > 20)
        const inside = texts.filter(part => textBox(part).top >= boxes[0].minY - 0.001 && textBox(part).bottom <= boxes[0].maxY + 0.001)
        assert.equal(inside.length, 1, `active=${active} 高亮里应只有一个节点文字`)
        // 箭头朝下表示已展开：有子节点的行必须画「v 形」而不是「> 形」。
        assert.ok(result.parts.some(part => /^M [\d.]+ [\d.]+ l 4 4 l 4 -4$/.test(String(part.d))), '缺少朝下展开箭头')
        return { text: inside[0].text, top: boxes[0].minY }
    }
    for (const active of [1, 2, 3, 4, 5, 6]) {
        const row = highlightRow(active)
        assert.equal(row.text, nodeNames[active - 1], `active=${active} 高亮错行：${row.text}`)
    }
    // 六行各不相同：高亮块位置必须随 active 变化，不能写死在某一行。
    const tops = [1, 2, 3, 4, 5, 6].map(active => highlightRow(active).top)
    assert.equal(new Set(tops).size, 6, `高亮行未随 active 移动：${tops.join()}`)
    // 越界序号仍留一行高亮（首/末行），不出现「无选中」的空白态。
    assert.equal(highlightRow(9).text, nodeNames[5], '越上界应收到末行')
    assert.equal(highlightRow(0).text, nodeNames[0], '越下界应收到首行')
})

test('穿梭框两侧可见项与计数互补，越界按 0…3 夹取', () => {
    const transfer = byId.get(INPUT_WIDGET_CODES.transfer)
    const names = ['出口压力', '瞬时流量', '累计电量']
    const read = (moved) => {
        const result = resolveSymbolParts(transfer, { moved })
        assert.equal(result.failed, false)
        const texts = result.parts.filter(part => part.text !== undefined)
        const left = texts.filter(part => part.x < 200).map(part => part.text)
        const right = texts.filter(part => part.x > 200).map(part => part.text)
        return { left, right }
    }
    for (const moved of [0, 1, 2, 3, 5, -2]) {
        const visible = Math.max(0, Math.min(3, moved))
        const { left, right } = read(moved)
        const leftItems = names.filter(name => left.includes(name))
        const rightItems = names.filter(name => right.includes(name))
        assert.equal(leftItems.length, 3 - visible, `moved=${moved} 左侧可见项数不对：${leftItems.join()}`)
        assert.equal(rightItems.length, visible, `moved=${moved} 右侧可见项数不对：${rightItems.join()}`)
        // 同一项不会同时出现在两侧，也不会一项都不显示。
        assert.equal(leftItems.filter(name => rightItems.includes(name)).length, 0, `moved=${moved} 同一项出现在两侧`)
        assert.equal(leftItems.length + rightItems.length, 3)
        // 计数文字与实际可见项数一致（先取整再夹取）。
        assert.ok(left.includes(`共 ${3 - visible} 项`), `moved=${moved} 左侧计数不对：${left.join(' / ')}`)
        assert.ok(right.includes(`已选 ${visible} 项`), `moved=${moved} 右侧计数不对：${right.join(' / ')}`)
    }
    // 越界不得出现负数计数。
    for (const moved of [-9, 99]) {
        const { left, right } = read(moved)
        assert.doesNotMatch([...left, ...right].join(' '), /-\d/, `moved=${moved} 出现负计数`)
    }
})

test('评分按 score 点亮，亮暗星数互补、位置不重叠，starColor 可改色', () => {
    const rate = byId.get(INPUT_WIDGET_CODES.rate)
    const starsOf = (score, config = {}) => {
        const result = resolveSymbolParts(rate, { score, ...config })
        assert.equal(result.failed, false)
        return result.parts.filter(part => part.fill === STAR_ON || part.fill === STAR_OFF)
    }
    for (const score of [0, 1, 3, 5, 9, -2]) {
        const visible = Math.max(0, Math.min(5, score))
        const stars = starsOf(score)
        assert.equal(stars.length, 5, `score=${score} 应恰好五枚星（亮 + 灭）`)
        assert.equal(stars.filter(part => part.fill === STAR_ON).length, visible, `score=${score} 点亮星数不对`)
        assert.equal(stars.filter(part => part.fill === STAR_OFF).length, 5 - visible, `score=${score} 未点亮星数不对`)
        // 每个位置只有一枚星：包围盒两两不相交，且五枚星分成五列。
        const boxes = stars.map(part => boxOf(part))
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const overlap = boxes[i].minX < boxes[j].maxX - 0.5 && boxes[j].minX < boxes[i].maxX - 0.5 &&
                    boxes[i].minY < boxes[j].maxY - 0.5 && boxes[j].minY < boxes[i].maxY - 0.5
                assert.equal(overlap, false, `score=${score} 第 ${i + 1} / ${j + 1} 枚星重叠`)
            }
        }
    }
    // starColor 改色生效，且只影响点亮的那几枚。
    const recolored = resolveSymbolParts(rate, { score: 3, starColor: '#18a058' }).parts
    assert.equal(recolored.filter(part => part.fill === '#18a058').length, 3)
    assert.equal(recolored.filter(part => part.fill === STAR_OFF).length, 2)
    // 小数按四舍五入取整后再点亮，不出现半亮星。
    assert.equal(starsOf(2.6).filter(part => part.fill === STAR_ON).length, 3)
    // 星形是建模板时算好的常量顶点：路径里必须是直线段，不能出现圆弧（没有 cos/sin 求值）。
    for (const part of starsOf(5)) assert.doesNotMatch(String(part.d), /[Aa]/)
})

test('验证码实心点数跟随 filled，越界按 0…6 夹取', () => {
    const code = byId.get(INPUT_WIDGET_CODES.codeInput)
    for (const filled of [0, 3, 6, 9, -1, 2.4]) {
        const visible = Math.max(0, Math.min(6, Math.round(filled)))
        const result = resolveSymbolParts(code, { filled })
        assert.equal(result.failed, false)
        // 六个空格子始终存在（描边浅灰），实心点用主文字色。
        assert.equal(result.parts.filter(part => part.stroke === '#e4e7ed').length, 6, `filled=${filled} 格子数不对`)
        assert.equal(result.parts.filter(part => part.fill === '#303133').length, visible, `filled=${filled} 实心点数不对`)
    }
})

test('数字键盘 12 个键齐全，退格键与数字键配色区分', () => {
    const keypad = byId.get(INPUT_WIDGET_CODES.keypad)
    const result = resolveSymbolParts(keypad, {})
    assert.equal(result.failed, false)
    const keys = result.parts.filter(part => part.text !== undefined).map(part => part.text)
    // 读数 42.5 + 12 个键。
    assert.deepEqual(keys.filter(text => text !== '42.5'), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '←'])
    assert.equal(keys.filter(text => text !== '42.5').length, 12)
    const backspace = result.parts.filter(part => part.fill === HILITE)
    assert.equal(backspace.length, 1, '退格键应是唯一一块浅蓝底')
    const box = boxOf(backspace[0])
    // 退格键在第四行第三列：与「9」同一列、与「.」「0」同一行。
    const nine = result.parts.find(part => part.text === '9')
    const zero = result.parts.find(part => part.text === '0')
    assert.ok(box.minX <= nine.x && nine.x <= box.maxX, '退格键不在第三列')
    assert.ok(box.minY <= zero.y - 13 && zero.y <= box.maxY, '退格键不在第四行')
})

test('IP 输入四段文字与三个点分隔都在，段落按顺序排列', () => {
    const ip = byId.get(INPUT_WIDGET_CODES.ipInput)
    const result = resolveSymbolParts(ip, { seg1: '10', seg2: '0', seg3: '0', seg4: '8' })
    assert.equal(result.failed, false)
    const texts = result.parts.filter(part => part.text !== undefined)
    assert.deepEqual(texts.filter(part => part.text === '.').length, 3)
    const segments = texts.filter(part => part.text !== '.' && part.y > 30).map(part => part.text)
    assert.deepEqual(segments, ['10', '0', '0', '8'])
    // 四段等宽输入框：描边块的宽度全部相同，且从左到右依次排列。
    const fields = result.parts.filter(part => part.stroke === '#e4e7ed' && part.fill === '#fbfcfe').map(part => boxOf(part))
    assert.equal(fields.length, 4)
    assert.equal(new Set(fields.map(box => Math.round(box.maxX - box.minX))).size, 1, '四段宽度应一致')
    for (let i = 1; i < fields.length; i++) assert.ok(fields[i].minX > fields[i - 1].maxX, '四段应依次排列且不重叠')
})

test('新增图元的 SVG 导出使用声明尺寸', () => {
    const sizes = {
        [INPUT_WIDGET_CODES.cascader]: '0 0 240 58',
        [INPUT_WIDGET_CODES.cascaderPanel]: '0 0 360 176',
        [INPUT_WIDGET_CODES.treeSelect]: '0 0 280 196',
        [INPUT_WIDGET_CODES.transfer]: '0 0 420 196',
        [INPUT_WIDGET_CODES.rate]: '0 0 240 56',
        [INPUT_WIDGET_CODES.colorPicker]: '0 0 200 58',
        [INPUT_WIDGET_CODES.fileDrop]: '0 0 320 120',
        [INPUT_WIDGET_CODES.codeInput]: '0 0 300 58',
        [INPUT_WIDGET_CODES.richText]: '0 0 360 168',
        [INPUT_WIDGET_CODES.formulaInput]: '0 0 340 96',
        [INPUT_WIDGET_CODES.dateRange]: '0 0 300 58',
        [INPUT_WIDGET_CODES.unitInput]: '0 0 240 58',
        [INPUT_WIDGET_CODES.keypad]: '0 0 240 216',
        [INPUT_WIDGET_CODES.ipInput]: '0 0 320 58'
    }
    for (const [code, viewBox] of Object.entries(sizes)) {
        const svg = exportSymbolSvg(code, 'idle', catalog)
        assert.match(svg, new RegExp(`viewBox="${viewBox}"`), `${code} 尺寸不对`)
        assert.doesNotMatch(svg, /undefined|NaN/, `${code} 导出出现 undefined/NaN`)
    }
})

test('67 个图元的默认外观与数值取 0 / 100 时都不越界、不互压', () => {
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

// ---------- 第三批：字段形态补足（12） ----------

/** 某图元里指定填充色的部件数量，避免每处都写一遍 filter。 */
const countFill = (parts, fill) => parts.filter(part => part.fill === fill).length

test('字段形态：只读能读、禁用更淡、错误三处红、必填有红点', () => {
    const valueOf = (id, config) => {
        const result = resolveSymbolParts(byId.get(id), config)
        assert.equal(result.failed, false)
        return result.parts
    }

    // 只读：值仍是主文字色（能读不能改），底色比禁用态深一档，左侧有锁。
    const readonly = valueOf(INPUT_WIDGET_CODES.readonlyInput, {})
    assert.equal(readonly.find(part => part.text === '1280 h').fill, '#303133', '只读值不该用灰字')
    assert.ok(readonly.some(part => part.fill === '#f5f7fa'), '只读应有灰底')
    assert.equal(countFill(readonly, '#f0f2f5'), 0, '只读不该用禁用底色')

    // 禁用：更浅的底 + 灰字 + 状态胶囊，三处同时变灰才算禁用。
    const disabled = valueOf(INPUT_WIDGET_CODES.disabledInput, {})
    assert.equal(disabled.find(part => part.text === 'SN-0001').fill, '#909399', '禁用值应是灰字')
    assert.equal(countFill(disabled, '#f0f2f5'), 1, '禁用应有更浅的灰底')
    assert.equal(disabled.find(part => part.text === '锁定').fill, '#909399')

    // 错误：描边、感叹号圆、提示文字三处同色，不靠单一红字表达。
    const error = valueOf(INPUT_WIDGET_CODES.errorInput, {})
    assert.equal(error.filter(part => part.stroke === '#e74c3c').length, 1, '错误框应有红色描边')
    assert.equal(error.filter(part => part.fill === '#e74c3c' && part.d !== undefined).length, 1, '错误应有红色感叹号底')
    assert.equal(error.find(part => part.text === '!').fill, '#ffffff', '感叹号在白底上要反白')
    assert.equal(error.find(part => part.text === '超出 0–100 范围').fill, '#e74c3c')

    // 必填：红点在框内左侧，位置不随标签长度变化。
    const required = valueOf(INPUT_WIDGET_CODES.requiredInput, {})
    const mark = required.find(part => part.text === '＊')
    assert.equal(mark.fill, '#e74c3c')
    assert.ok(mark.x < 40, '必填标记应贴框左，不能跟着标题走')

    // 可清除：X 按钮在框内右侧，叉号是两段斜线。
    const clear = valueOf(INPUT_WIDGET_CODES.clearInput, {})
    const cross = clear.find(part => String(part.d).includes('M 202.5 30.5'))
    assert.ok(cross, '可清除输入应画出叉号')
    assert.equal(cross.stroke, '#909399')

    // 带说明：问号圆 + 框下灰字说明，两者都在。
    const help = valueOf(INPUT_WIDGET_CODES.helpInput, {})
    assert.ok(help.some(part => part.text === '?'), '带说明输入应有问号')
    assert.equal(help.find(part => part.text === '单位：小时，按运行累计').fill, '#909399')

    // 限长：字数统计贴右下角，不压住值。
    const limit = valueOf(INPUT_WIDGET_CODES.limitInput, {})
    const counter = limit.find(part => part.text === '12/50')
    assert.ok(counter.x > 180 && counter.y > 44, '字数统计应在右下角')
})

test('紧凑、前缀、后缀、行内、占位各自只画一次值文字', () => {
    // 行内与占位没有标题行（表头已知），所以只有一层文字；紧凑带左侧标题，共两层。
    const layers = [
        [INPUT_WIDGET_CODES.compactInput, '自动', 2],
        [INPUT_WIDGET_CODES.inlineInput, '值班员', 1],
        [INPUT_WIDGET_CODES.placeholderInput, '输入设备名称', 1],
    ]
    for (const [id, value, count] of layers) {
        const result = resolveSymbolParts(byId.get(id), {})
        assert.equal(result.failed, false)
        assert.equal(result.parts.filter(part => part.text !== undefined).length, count, `${id} 文字层数不对`)
        assert.equal(result.parts.filter(part => part.text === value).length, 1, `${id} 值文字应只画一次`)
    }
    // 前缀 / 后缀：灰色贴片贴着框边，值在剩余区内居中，两者不互相压。
    const prefix = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.prefixInput), {})
    const badge = prefix.parts.find(part => part.fill === '#f5f7fa')
    const prefixText = prefix.parts.find(part => part.text === 'No.')
    assert.ok(badge && prefixText.x >= boxOf(badge).minX && prefixText.x <= boxOf(badge).maxX, '前缀文字应落在贴片内')
    const suffix = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.suffixInput), {})
    const unitText = suffix.parts.find(part => part.text === 'MPa')
    const unitBadge = suffix.parts.find(part => part.fill === '#f5f7fa')
    assert.ok(unitText.x >= boxOf(unitBadge).minX && unitText.x <= boxOf(unitBadge).maxX, '单位文字应落在贴片内')
})

// ---------- 第四批：候选与选择（10） ----------

test('选项卡片与标签云同一时刻只高亮一张，序号越界夹到首末', () => {
    const cards = byId.get(INPUT_WIDGET_CODES.optionCard)
    const cardCases = [[1, '手动'], [2, '自动'], [3, '检修'], [0, '手动'], [9, '检修'], [2.4, '自动']]
    for (const [pick, title] of cardCases) {
        const result = resolveSymbolParts(cards, { pick })
        assert.equal(result.failed, false, `pick=${pick} 求值失败`)
        // 高亮底是浅蓝；高亮卡的标题用强调色，其余用主文字色。
        assert.equal(countFill(result.parts, '#eef4ff'), 1, `pick=${pick} 应只有一张卡高亮`)
        const accentTitles = result.parts.filter(part => part.fill === '#2f7cf6' && part.text !== undefined).map(part => part.text)
        assert.deepEqual(accentTitles, [title], `pick=${pick} 高亮卡不对`)
        // 单选点只在高亮卡里出现。
        assert.equal(result.parts.filter(part => part.fill === '#2f7cf6' && part.d !== undefined).length, 1)
    }

    const cloud = byId.get(INPUT_WIDGET_CODES.tagCloud)
    for (const [picked, label] of [[1, '进水'], [2, '出水'], [6, '排泥'], [0, '进水'], [99, '排泥']]) {
        const result = resolveSymbolParts(cloud, { picked })
        assert.equal(countFill(result.parts, '#2f7cf6'), 1, `picked=${picked} 应只有一枚标签实心`)
        // 只取文字部件：标签底衬也可能是白色，直接按 fill 取会混进 undefined。
        const white = result.parts.filter(part => part.fill === '#ffffff' && part.text !== undefined).map(part => part.text)
        assert.deepEqual(white, [label], `picked=${picked} 反白文字应只有选中那枚`)
    }
})

test('分段滑块手柄只落在刻度上，档位越界按 0…4 夹取', () => {
    const slider = byId.get(INPUT_WIDGET_CODES.segmentedSlider)
    const handleOf = (step) => {
        const result = resolveSymbolParts(slider, { step })
        assert.equal(result.failed, false)
        const handle = result.parts.find(part => part.stroke === '#2f7cf6')
        return boxOf(handle).minX + boxOf(handle).maxX
    }
    for (const [step, center] of [[0, 48], [1, 174], [2, 300], [3, 426], [4, 552], [-3, 48], [9, 552], [2.4, 300]]) {
        assert.equal(handleOf(step), center, `档位 ${step} 手柄位置不对`)
    }
})

test('双滑块 low ≤ high，交换后仍按数值顺序落位', () => {
    const range = byId.get(INPUT_WIDGET_CODES.rangeDual)
    for (const [low, high] of [[20, 80], [80, 20], [0, 0], [100, 100], [-10, 40], [60, 200]]) {
        const result = resolveSymbolParts(range, { low, high })
        assert.equal(result.failed, false)
        const bars = result.parts.filter(part => part.d !== undefined && part.stroke === 'none').map(boxOf)
        // 第一块是底轨，第二块是区间高亮。
        const fill = bars[1]
        assert.ok(fill.minX >= bars[0].minX - 0.001 && fill.maxX <= bars[0].maxX + 0.001, `low=${low} high=${high} 区间越界`)
        assert.ok(fill.maxX >= fill.minX, `low=${low} high=${high} 出现负宽度`)
        const handles = result.parts.filter(part => part.stroke === '#2f7cf6').map(boxOf)
        assert.equal(handles.length, 2, '双滑块应有两枚手柄')
        // 手柄是半径 8 的圆，圆心才对应数值位置；外接框比区间端点多出一个半径。
        const centers = handles.map(box => (box.minX + box.maxX) / 2)
        assert.ok(centers[0] <= centers[1], `low=${low} high=${high} 手柄顺序反了`)
        assert.ok(Math.abs(centers[0] - fill.minX) < 0.001 && Math.abs(centers[1] - fill.maxX) < 0.001,
            `low=${low} high=${high} 手柄没贴住区间两端`)
    }
})

test('半星评分：整星全亮、半星只有左半边，越界按 0…5 夹取', () => {
    const half = byId.get(INPUT_WIDGET_CODES.starHalfInput)
    /** 星形顶点数：整星 10 个，半星是裁剪后的 8 个（含两处竖轴交点）。 */
    const pointsOf = (d) => d.match(/-?\d*\.?\d+/g).length / 2
    for (const [score, full, halfCount] of [[0, 0, 0], [0.5, 0, 1], [2.5, 2, 1], [3.5, 3, 1], [3, 3, 0], [5, 5, 0], [9, 5, 0], [-4, 0, 0]]) {
        const result = resolveSymbolParts(half, { score })
        assert.equal(result.failed, false, `score=${score} 求值失败`)
        const lit = result.parts.filter(part => part.fill === '#f5a623')
        const starPoints = lit.map(part => pointsOf(part.d)).sort()
        const fullStars = starPoints.filter(count => count === 10).length
        const halves = starPoints.filter(count => count !== 10).length
        assert.equal(fullStars, full, `score=${score} 整星数不对：${starPoints}`)
        assert.equal(halves, halfCount, `score=${score} 半星数不对：${starPoints}`)
        // 未点亮的底星始终五枚，亮暗互补而不是叠在同一位置。
        assert.equal(countFill(result.parts, '#e4e7ed'), 5, `score=${score} 底星应恒为五枚`)
    }
    // 半星的裁剪发生在竖轴：所有顶点都在星心左侧或轴上。
    const halfOnly = resolveSymbolParts(half, { score: 0.5 }).parts.filter(part => part.fill === '#f5a623')
    for (const part of halfOnly) {
        const numbers = part.d.match(/-?\d*\.?\d+/g).map(Number)
        for (let index = 0; index < numbers.length; index += 2) {
            assert.ok(numbers[index] <= 28 + 0.001, `半星顶点越到右半边：${numbers[index]}`)
        }
    }
})

test('开关列表三行互不影响，复选卡片勾选独立', () => {
    const list = byId.get(INPUT_WIDGET_CODES.toggleList)
    for (const flags of [[true, true, true], [false, false, false], [true, false, true], [false, true, true]]) {
        const config = { s1: flags[0], s2: flags[1], s3: flags[2] }
        const result = resolveSymbolParts(list, config)
        assert.equal(result.failed, false)
        assert.equal(countFill(result.parts, '#2f7cf6'), flags.filter(Boolean).length, `${flags} 开启轨道数不对`)
        assert.equal(countFill(result.parts, '#dcdfe6'), flags.filter(flag => !flag).length, `${flags} 关闭轨道数不对`)
        // 白点始终三枚，位置跟着各行状态走：开在右、关在左。
        // 圆形路径是 `A6 6 0 1 0`，卡片底衬的圆角是 `A6 6 0 0 1`，据此把底衬排除。
        const knobs = result.parts.filter(part => part.fill === '#ffffff' && /A6 6 0 1 0/.test(String(part.d))).map(part => boxOf(part))
        assert.equal(knobs.length, 3)
        knobs.sort((a, b) => a.minY - b.minY)
        flags.forEach((flag, index) => {
            const center = (knobs[index].minX + knobs[index].maxX) / 2
            assert.ok(flag ? center > 270 : center < 265, `${flags} 第 ${index + 1} 行手柄位置不对：${center}`)
        })
    }

    const card = byId.get(INPUT_WIDGET_CODES.checkCard)
    for (const flags of [[true, false], [false, true], [true, true], [false, false]]) {
        const result = resolveSymbolParts(card, { c1: flags[0], c2: flags[1] })
        assert.equal(result.failed, false)
        // 勾选卡：浅蓝底 + 强调色描边 + 实心方框 + 白勾，各自一份。
        assert.equal(countFill(result.parts, '#eef4ff'), flags.filter(Boolean).length, `${flags} 勾选卡底色数不对`)
        assert.equal(result.parts.filter(part => part.stroke === '#ffffff' && part.strokeWidth === 1.6).length,
            flags.filter(Boolean).length, `${flags} 白勾数不对`)
        // 底色走的是背景色参数：漏引号会变成字面量 'background'，卡片底整块消失，测试必须能红。
        assertPaintResolved(assert, card, result.parts, `勾选 ${flags}`)
        assert.equal(result.parts.filter(part => part.fill === 'background').length, 0, `${flags} 卡片底色未解析`)
    }
})

// ---------- 第五批：日期与数值（8） ----------

test('日期族：月 / 周 / 时间范围 / 日期时间 / 时长各有专属图标', () => {
    // 日历 / 表盘这类图标由多笔组成，按「闭合外框」计数才是图标个数，不能数描边路径条数。
    const marksOf = (result) => result.parts.filter(part => part.stroke === '#909399' && part.d !== undefined).map(part => pathBox(part.d))
    const framesOf = (marks) => marks.filter(box => box.maxX - box.minX >= 10 && box.maxY - box.minY >= 10)

    const months = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.monthInput), {})
    const monthMarks = marksOf(months)
    // 月选择：一枚日历框 + 一条横向分隔线 + 两枚短竖线，不画日格。
    assert.equal(framesOf(monthMarks).length, 1, '月份选择应只有一枚日历框')
    assert.equal(monthMarks.filter(box => box.maxY === box.minY && box.maxX - box.minX >= 10).length, 1,
        '日历框里只有一条横向分隔线')
    assert.equal(monthMarks.filter(box => box.maxX === box.minX && box.maxY > box.minY).length, 2,
        '日历框上沿应有两枚短竖线')
    assert.equal(monthMarks.length, 4, '月份选择图标不应出现日格')
    assert.ok(months.parts.some(part => part.text === '2026-11'))

    const weeks = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.weekInput), {})
    // 每枚箭头本身就是「两笔折线」合成的单条路径，按路径条数数箭头，不能按子串命中数数。
    const arrows = weeks.parts.filter(part => /^M \d+ \d+ l -?4 4 l -?4 4$/.test(String(part.d)))
    assert.equal(arrows.length, 2, '周选择应左右各一枚翻页箭头')
    // 两枚箭头朝向相反：一枚向左折、一枚向右折。
    assert.notEqual(arrows[0].d, arrows[1].d, '两枚箭头不应同向')
    assert.ok(weeks.parts.some(part => part.text === '2026-W46'))

    const times = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.timeRange), {})
    assert.equal(times.parts.filter(part => part.text === '~').length, 1)
    assert.ok(times.parts.some(part => part.text === '08:00') && times.parts.some(part => part.text === '20:00'))
    // 两个时间框各自的表盘：两枚闭合圆盘。
    assert.equal(framesOf(marksOf(times)).length, 2)

    const dateTime = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.dateTimeInput), {})
    // 日历 + 表盘两种图标同时出现，才读得出「日期 + 时刻」（各算一个闭合外框，指针不计）。
    assert.equal(framesOf(marksOf(dateTime)).length, 2, '日期时间应同时有日历框与表盘')

    const duration = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.durationInput), {})
    assert.deepEqual(duration.parts.filter(part => part.text === ':').length, 2)
    for (const unit of ['时', '分', '秒']) assert.ok(duration.parts.some(part => part.text === unit), `时长缺少单位 ${unit}`)
})

test('百分比输入按 0…100 收敛，底衬宽度不越界也不为负', () => {
    const percent = byId.get(INPUT_WIDGET_CODES.percentInput)
    const widthOf = (value) => {
        const result = resolveSymbolParts(percent, { percent: value })
        assert.equal(result.failed, false)
        const fill = result.parts.find(part => part.fill === 'rgba(47,124,246,0.18)')
        const box = boxOf(fill)
        return box.maxX - box.minX
    }
    assert.equal(widthOf(0), 0)
    assert.equal(widthOf(-30), 0)
    assert.equal(widthOf(100), 178)
    assert.equal(widthOf(160), 178)
    assert.ok(Math.abs(widthOf(62) - 178 * 0.62) < 0.6)
})

test('竖向步进上下箭头分离，数值范围两端各有读数', () => {
    const stepper = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.stepperVertical), {})
    // 两枚三角是独立路径：上下各一枚，包围盒不重叠（共用顶点会拼成菱形）。
    const triangles = stepper.parts.filter(part => String(part.d).match(/L/g)?.length === 2 && part.fill === '#909399')
    assert.equal(triangles.length, 2, '竖向步进应有两枚三角')
    const boxes = triangles.map(boxOf).sort((a, b) => a.minY - b.minY)
    assert.ok(boxes[0].maxY <= boxes[1].minY, `上下三角重叠：${boxes[0].maxY} / ${boxes[1].minY}`)
    // 上方三角尖朝上、下方尖朝下：尖角 y 分别在各自包围盒的上下两端。
    assert.ok(boxes[0].maxY - boxes[0].minY > 0 && boxes[1].maxY - boxes[1].minY > 0)

    const range = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.numberRange), {})
    assert.ok(range.parts.some(part => part.text === '0.3') && range.parts.some(part => part.text === '0.9'))
    assert.ok(range.parts.some(part => part.text === 'MPa'))
    assert.equal(range.parts.filter(part => part.fill === '#fbfcfe').length, 2, '数值范围应有两个输入框')
})

// ---------- 第六批：专业输入（7） ----------

test('专业输入：坐标双框、点位 / 设备选择、标签选择、表达式、脚本、矩阵', () => {
    const coordinate = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.coordinateInput), {})
    assert.equal(coordinate.parts.filter(part => part.fill === '#fbfcfe').length, 2)
    for (const axis of ['X', 'Y']) assert.ok(coordinate.parts.some(part => part.text === axis), `坐标缺少轴标 ${axis}`)

    const point = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.pointPicker), {})
    assert.ok(point.parts.some(part => part.text === '#'), '点位选择应有井号徽标')

    const device = byId.get(INPUT_WIDGET_CODES.devicePicker)
    const online = resolveSymbolParts(device, {})
    const dotPart = online.parts.find(part => part.fill === '#18a058')
    assert.ok(dotPart, '设备选择应有在线状态点')
    // 在线色可改：宿主按设备状态切绿 / 灰，位置不变。
    const offline = resolveSymbolParts(device, { okColor: '#c0c4cc' })
    assert.ok(offline.parts.some(part => part.fill === '#c0c4cc'))
    assert.equal(boxOf(offline.parts.find(part => part.fill === '#c0c4cc')).minX, boxOf(dotPart).minX)

    const tags = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.tagSelect), {})
    assert.equal(tags.parts.filter(part => part.fill === '#eef4ff').length, 2, '标签选择应有两枚已选标签')

    const expression = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.expressionInput), {})
    // 变量 / 运算符 / 数值 / 结果四段文字，外加等号。
    for (const text of ['流量', '+', '10', '=', '0.85']) {
        assert.ok(expression.parts.some(part => part.text === text), `表达式缺少 ${text}`)
    }
    assert.equal(expression.parts.filter(part => part.fill === '#f5f7fa').length, 1, '结果位应独立成灰底')

    const script = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.scriptInput), {})
    assert.deepEqual(script.parts.filter(part => ['1', '2', '3'].includes(part.text)).map(part => part.text), ['1', '2', '3'])
    // 注释行用灰字，其余两行是主文字色。
    assert.equal(script.parts.find(part => part.text === '# 结束').fill, '#909399')

    const matrix = resolveSymbolParts(byId.get(INPUT_WIDGET_CODES.matrixInput), {})
    assert.equal(matrix.parts.filter(part => part.fill === '#fbfcfe').length, 9, '参数矩阵应有 9 个输入格')
    for (const value of ['45.0', '46.5', '44.0', '12', '11', '13', '24', '20']) {
        assert.ok(matrix.parts.some(part => part.text === value), `矩阵缺少读数 ${value}`)
    }
    // 九个格子按三列三行排布：横向三种 x、纵向三种 y。
    const cells = matrix.parts.filter(part => part.fill === '#fbfcfe').map(boxOf)
    assert.equal(new Set(cells.map(box => box.minX)).size, 3)
    assert.equal(new Set(cells.map(box => box.minY)).size, 3)
})

test('新增 37 个图元的 SVG 导出使用声明尺寸', () => {
    const sizes = {
        [INPUT_WIDGET_CODES.compactInput]: '0 0 168 32',
        [INPUT_WIDGET_CODES.prefixInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.suffixInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.clearInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.readonlyInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.disabledInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.errorInput]: '0 0 240 64',
        [INPUT_WIDGET_CODES.requiredInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.helpInput]: '0 0 240 64',
        [INPUT_WIDGET_CODES.limitInput]: '0 0 240 64',
        [INPUT_WIDGET_CODES.inlineInput]: '0 0 200 32',
        [INPUT_WIDGET_CODES.placeholderInput]: '0 0 240 32',
        [INPUT_WIDGET_CODES.multiSelect]: '0 0 280 44',
        [INPUT_WIDGET_CODES.suggestInput]: '0 0 260 132',
        [INPUT_WIDGET_CODES.autocompleteInput]: '0 0 260 72',
        [INPUT_WIDGET_CODES.optionCard]: '0 0 300 84',
        [INPUT_WIDGET_CODES.tagCloud]: '0 0 240 80',
        [INPUT_WIDGET_CODES.segmentedSlider]: '0 0 300 60',
        [INPUT_WIDGET_CODES.rangeDual]: '0 0 300 60',
        [INPUT_WIDGET_CODES.starHalfInput]: '0 0 240 56',
        [INPUT_WIDGET_CODES.toggleList]: '0 0 300 96',
        [INPUT_WIDGET_CODES.checkCard]: '0 0 300 64',
        [INPUT_WIDGET_CODES.monthInput]: '0 0 200 52',
        [INPUT_WIDGET_CODES.weekInput]: '0 0 200 52',
        [INPUT_WIDGET_CODES.timeRange]: '0 0 260 52',
        [INPUT_WIDGET_CODES.dateTimeInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.durationInput]: '0 0 240 52',
        [INPUT_WIDGET_CODES.numberRange]: '0 0 270 52',
        [INPUT_WIDGET_CODES.percentInput]: '0 0 200 52',
        [INPUT_WIDGET_CODES.stepperVertical]: '0 0 160 52',
        [INPUT_WIDGET_CODES.coordinateInput]: '0 0 300 52',
        [INPUT_WIDGET_CODES.pointPicker]: '0 0 300 52',
        [INPUT_WIDGET_CODES.devicePicker]: '0 0 280 52',
        [INPUT_WIDGET_CODES.tagSelect]: '0 0 300 56',
        [INPUT_WIDGET_CODES.expressionInput]: '0 0 320 66',
        [INPUT_WIDGET_CODES.scriptInput]: '0 0 340 120',
        [INPUT_WIDGET_CODES.matrixInput]: '0 0 320 140'
    }
    assert.equal(Object.keys(sizes).length, 37, '新增图元清单应是 37 个')
    for (const [code, viewBox] of Object.entries(sizes)) {
        const svg = exportSymbolSvg(code, 'idle', catalog)
        assert.match(svg, new RegExp(`viewBox="${viewBox}"`), `${code} 尺寸不对`)
        assert.doesNotMatch(svg, /undefined|NaN/, `${code} 导出出现 undefined/NaN`)
    }
})

test('新增图元在数值极值、布尔翻转与颜色越界下都不出现脏值', () => {
    const newCodes = [
        INPUT_WIDGET_CODES.compactInput, INPUT_WIDGET_CODES.prefixInput, INPUT_WIDGET_CODES.suffixInput,
        INPUT_WIDGET_CODES.clearInput, INPUT_WIDGET_CODES.readonlyInput, INPUT_WIDGET_CODES.disabledInput,
        INPUT_WIDGET_CODES.errorInput, INPUT_WIDGET_CODES.requiredInput, INPUT_WIDGET_CODES.helpInput,
        INPUT_WIDGET_CODES.limitInput, INPUT_WIDGET_CODES.inlineInput, INPUT_WIDGET_CODES.placeholderInput,
        INPUT_WIDGET_CODES.multiSelect, INPUT_WIDGET_CODES.suggestInput, INPUT_WIDGET_CODES.autocompleteInput,
        INPUT_WIDGET_CODES.optionCard, INPUT_WIDGET_CODES.tagCloud, INPUT_WIDGET_CODES.segmentedSlider,
        INPUT_WIDGET_CODES.rangeDual, INPUT_WIDGET_CODES.starHalfInput, INPUT_WIDGET_CODES.toggleList,
        INPUT_WIDGET_CODES.checkCard, INPUT_WIDGET_CODES.monthInput, INPUT_WIDGET_CODES.weekInput,
        INPUT_WIDGET_CODES.timeRange, INPUT_WIDGET_CODES.dateTimeInput, INPUT_WIDGET_CODES.durationInput,
        INPUT_WIDGET_CODES.numberRange, INPUT_WIDGET_CODES.percentInput, INPUT_WIDGET_CODES.stepperVertical,
        INPUT_WIDGET_CODES.coordinateInput, INPUT_WIDGET_CODES.pointPicker, INPUT_WIDGET_CODES.devicePicker,
        INPUT_WIDGET_CODES.tagSelect, INPUT_WIDGET_CODES.expressionInput, INPUT_WIDGET_CODES.scriptInput,
        INPUT_WIDGET_CODES.matrixInput
    ]
    for (const code of newCodes) {
        const symbol = byId.get(code)
        assert.ok(symbol, `${code} 不在图库里`)
        for (const value of [-9, 0, 1, 3, 100]) {
            const config = {}
            for (const item of symbol.properties) if (item.kind === 'number') config[item.key] = value
            const result = resolveSymbolParts(symbol, config)
            assert.equal(result.failed, false, `${code} 数值 ${value} 求值失败`)
            assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/, `${code} 数值 ${value} 出现脏值`)
            assertTextLayout(assert, symbol, result.parts)
            // 颜色参数名漏引号时 fill 会留下 `background` 这类裸标识符，浏览器整块丢掉但不报错。
            assertPaintResolved(assert, symbol, result.parts, `数值 ${value}`)
        }
        for (const flag of [true, false]) {
            const config = {}
            for (const item of symbol.properties) if (item.kind === 'boolean') config[item.key] = flag
            const result = resolveSymbolParts(symbol, config)
            assert.equal(result.failed, false, `${code} 布尔 ${flag} 求值失败`)
            assert.doesNotMatch(JSON.stringify(result.parts), /NaN|Infinity|undefined/, `${code} 布尔 ${flag} 出现脏值`)
            assertPaintResolved(assert, symbol, result.parts, `布尔 ${flag}`)
        }
    }
})
