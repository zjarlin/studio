import test from 'node:test'
import assert from 'node:assert/strict'
import { BUTTON_WIDGET_CODES, BUTTON_WIDGETS_PLUGIN as plugin } from './index.mjs'
import { resolveSymbolParts } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { normalizeSymbolConfig } from '../../../../../common/canvas-kernel/src/plugin/config.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../graphics/scene.mjs'

const catalog = plugin.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))

test('18 个按钮图元编码唯一，分类、端口与参数声明齐备', () => {
  assert.equal(plugin.symbols.length, 18)
  assert.equal(new Set(plugin.symbols.map(symbol => symbol.id)).size, 18)
  assert.deepEqual(Object.values(BUTTON_WIDGET_CODES).sort(), plugin.symbols.map(symbol => symbol.id).sort())
  for (const symbol of plugin.symbols) {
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
  registerPlugins(plugin)
  try {
    const config = normalizeSymbolConfig(BUTTON_WIDGET_CODES.emergency, { label: '急停' })
    const reloaded = JSON.parse(JSON.stringify(config))
    const svg = symbolSvgParts(BUTTON_WIDGET_CODES.emergency, 'idle', 'test', catalog, reloaded)
    assert.match(svg, />急停</)
    assert.doesNotMatch(svg, /undefined|NaN/)
    assert.match(exportSymbolSvg(BUTTON_WIDGET_CODES.icon, 'idle', catalog), /viewBox="0 0 40 40"/)
    assert.match(exportSymbolSvg(BUTTON_WIDGET_CODES.toolBar, 'idle', catalog), /viewBox="0 0 320 38"/)
  } finally {
    unregisterPlugin(plugin.id)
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
const textBoxes = (parts) =>
  parts
    .filter(part => part.text !== undefined)
    .map(part => ({ ...textBox(part), text: part.text, y: part.y }))

test('默认布局不留文字越界或文字互压', () => {
  for (const symbol of catalog) {
    const { parts } = resolveSymbolParts(symbol, {})
    for (const part of textBoxes(parts)) {
      assert.ok(part.left >= 4 && part.right <= symbol.width - 4, `${symbol.id} 文字越界：${part.text}`)
    }
    const texts = textBoxes(parts)
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const vertical = Math.abs(texts[i].y - texts[j].y) < ((texts[i].size + texts[j].size) / 2) * 0.92
        const horizontal = texts[i].left < texts[j].right - 1 && texts[j].left < texts[i].right - 1
        assert.equal(vertical && horizontal, false, `${symbol.id} 文字重叠：${texts[i].text} / ${texts[j].text}`)
      }
    }
  }
})
