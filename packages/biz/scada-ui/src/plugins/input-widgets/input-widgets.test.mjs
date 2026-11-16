import test from 'node:test'
import assert from 'node:assert/strict'
import { INPUT_WIDGET_CODES, INPUT_WIDGETS_PLUGIN as plugin } from './index.mjs'
import { resolveSymbolParts } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { normalizeSymbolConfig } from '../../../../../common/canvas-kernel/src/plugin/config.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../graphics/scene.mjs'

const catalog = plugin.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('16 个输入控件编码唯一，参数与声明一一对应', () => {
  assert.equal(plugin.symbols.length, 16)
  assert.equal(new Set(plugin.symbols.map(symbol => symbol.id)).size, 16)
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

// parts 里的矩形/圆会被规范化成 path 的 d，这里按命令走一遍取包围盒；
// 直接抓所有数字会把圆弧的 large-arc/sweep 标志位（0/1）也算进坐标。
const pathBox = (d) => {
  const tokens = String(d).match(/[MLHVACSQZmlhvacsqz]|-?\d*\.?\d+/g) ?? []
  let x = 0
  let y = 0
  let command = ''
  const xs = []
  const ys = []
  const record = () => {
    xs.push(x)
    ys.push(y)
  }
  let i = 0
  const next = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) command = tokens[i++]
    switch (command.toUpperCase()) {
      case 'M':
      case 'L':
      case 'T':
        x = next(); y = next(); record()
        break
      case 'H':
        x = next(); record()
        break
      case 'V':
        y = next(); record()
        break
      case 'A':
        next(); next(); next(); next(); next(); x = next(); y = next(); record()
        break
      case 'C':
        next(); next(); next(); next(); x = next(); y = next(); record()
        break
      case 'S':
      case 'Q':
        next(); next(); x = next(); y = next(); record()
        break
      case 'Z':
        break
      default:
        i++
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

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
