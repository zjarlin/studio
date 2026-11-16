import test from 'node:test'
import assert from 'node:assert/strict'
import { INPUT_WIDGET_CODES, INPUT_WIDGETS_PLUGIN as plugin } from './index.mjs'
import { resolveSymbolParts } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { normalizeSymbolConfig } from '../../../../../common/canvas-kernel/src/plugin/config.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../graphics/scene.mjs'
import { assertTextLayout, boxOf, pathBox, textBox } from '../widget-test-kit.mjs'

const catalog = plugin.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('30 个输入控件编码唯一，参数与声明一一对应', () => {
  assert.equal(plugin.symbols.length, 30)
  assert.equal(new Set(plugin.symbols.map(symbol => symbol.id)).size, 30)
  assert.deepEqual(Object.values(INPUT_WIDGET_CODES).sort(), plugin.symbols.map(symbol => symbol.id).sort())
  for (const symbol of plugin.symbols) {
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
  registerPlugins(plugin)
  try {
    const config = normalizeSymbolConfig(INPUT_WIDGET_CODES.selectInput, { value: '手动' })
    const reloaded = JSON.parse(JSON.stringify(config))
    const svg = symbolSvgParts(INPUT_WIDGET_CODES.selectInput, 'idle', 'test', catalog, reloaded)
    assert.match(svg, />手动</)
    assert.doesNotMatch(svg, /undefined|NaN/)
    assert.match(exportSymbolSvg(INPUT_WIDGET_CODES.textInput, 'idle', catalog), /viewBox="0 0 260 58"/)
    assert.match(exportSymbolSvg(INPUT_WIDGET_CODES.uploadBox, 'idle', catalog), /viewBox="0 0 300 100"/)
  } finally {
    unregisterPlugin(plugin.id)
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

test('30 个图元的默认外观与数值取 0 / 100 时都不越界、不互压', () => {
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
