import test from 'node:test'
import assert from 'node:assert/strict'
import { SWITCH_WIDGET_CODES, SWITCH_WIDGETS_PLUGIN as plugin } from './index.mjs'
import { resolveSymbolParts } from '../../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { registerPlugins, unregisterPlugin } from '../../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { normalizeSymbolConfig } from '../../../../../common/canvas-kernel/src/plugin/config.mjs'
import { exportSymbolSvg, symbolSvgParts } from '../../graphics/scene.mjs'
import { assertPaintResolved, assertTextLayout, centerOf, lineAngle, pathBox } from '../widget-test-kit.mjs'

const catalog = plugin.symbols.map(symbol => ({ ...symbol, code: symbol.id, signals: [] }))
const byId = new Map(catalog.map(symbol => [symbol.id, symbol]))
const partsOf = (code, config = {}) => {
  const result = resolveSymbolParts(byId.get(code), config)
  assert.equal(result.failed, false, `${code} 模板求值失败`)
  return result.parts
}

const ACCENT = '#2f7cf6'
const GRAY_TRACK = '#dcdfe6'

test('28 个开关·旋钮图元编码唯一，分类、端口与参数声明齐备', () => {
  assert.equal(plugin.symbols.length, 28)
  assert.equal(new Set(plugin.symbols.map(symbol => symbol.id)).size, 28)
  assert.deepEqual(Object.values(SWITCH_WIDGET_CODES).sort(), plugin.symbols.map(symbol => symbol.id).sort())
  for (const symbol of plugin.symbols) {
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
  registerPlugins(plugin)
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
    unregisterPlugin(plugin.id)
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

test('默认布局不留文字越界或文字互压', () => {
  for (const symbol of catalog) assertTextLayout(assert, symbol, partsOf(symbol.id))
})
