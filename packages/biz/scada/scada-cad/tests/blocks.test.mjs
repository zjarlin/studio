import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCadGraphics, equipmentCodeFor, CAD_BLOCK_SYMBOLS } from '../frontend/graphics/cad-import/blocks.mjs'

const line = (x1, y1, x2, y2, layer = '0', handle = 'A') =>
  `0\nLINE\n5\n${handle}\n8\n${layer}\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}\n`
const text = (value, x, y, layer = 'TEXT') =>
  `0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n40\n2.5\n1\n${value}\n`
const block = (name, body) => `0\nBLOCK\n2\n${name}\n70\n0\n10\n0\n20\n0\n${body}0\nENDBLK\n`
const insert = (name, x, y) => `0\nINSERT\n8\n0\n2\n${name}\n10\n${x}\n20\n${y}\n`
const dxf = (entities, blocks = '') =>
  `0\nSECTION\n2\nBLOCKS\n${blocks}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`

const frame = [
  line(0, 0, 600, 0, 'FRAME', 'F1'),
  line(600, 0, 600, 400, 'FRAME', 'F2'),
  line(600, 400, 0, 400, 'FRAME', 'F3'),
  line(0, 400, 0, 0, 'FRAME', 'F4'),
  text('（测试图幅）', 250, 380, 'TEXT'),
  text('0001', 300, 380, 'TEXT')
].join('')
const valveBlock = block('球阀', [
  line(-8, 0, 8, 0, 'VALVE'),
  line(-8, -8, 8, 8, 'VALVE'),
  line(-8, 8, 8, -8, 'VALVE')
].join(''))

test('块 INSERT → 图元定义与场景节点；同一条管道建立两个节点之间的连线', () => {
  const source = dxf(
    frame +
      insert('球阀', 100, 200) +
      insert('球阀', 300, 200) +
      line(100, 200, 300, 200, 'PIPE', 'P1') +
      text('XV0101', 100, 220),
    valveBlock
  )
  const result = buildCadGraphics(source)
  assert.equal(result.sheets.length, 1)
  const entry = result.sheets[0]
  assert.equal(entry.sheet.id, 'sheet-1')
  assert.equal(entry.scene.nodes.length, 2)
  assert.equal(entry.scene.connections.length, 1)
  assert.equal(entry.scene.nodes[0].symbol, 'custom_cad_ball_valve')
  assert.equal(entry.scene.nodes[0].label, 'XV0101')
  assert.ok(entry.scene.nodes.every((node) => node.x >= 16 && node.y >= 16))
  const definition = result.symbols.find((symbol) => symbol.code === 'custom_cad_ball_valve')
  assert.ok(definition)
  assert.ok(definition.width >= 16 && definition.height >= 16)
  assert.deepEqual(definition.ports.map((port) => port.id), ['left', 'right', 'top', 'bottom'])
  assert.ok(definition.parts.some((part) => part.d.includes('M')))
})

test('设备线条 + 位号/名称识别为设备族，位号覆盖优先于规则推断', () => {
  const source = dxf(
    frame +
      text('P0101', 400, 300, 'TAG') +
      text('反应釜', 400, 280, 'NAME') +
      line(350, 300, 450, 300, 'PIPE', 'P1')
  )
  const auto = buildCadGraphics(source)
  const autoNode = auto.sheets[0].scene.nodes.find((node) => node.label.startsWith('P0101'))
  assert.ok(autoNode)
  assert.equal(autoNode.symbol, 'centrifugal-pump')
  assert.deepEqual(auto.sheets[0].candidates.map((candidate) => candidate.tag), ['P0101'])
  assert.equal(auto.sheets[0].candidates[0].fallbackCode, 'centrifugal-pump')

  const overridden = buildCadGraphics(source, { tagOverrides: { P0101: 'reactor' } })
  const overriddenNode = overridden.sheets[0].scene.nodes.find((node) => node.label.startsWith('P0101'))
  assert.ok(overriddenNode)
  assert.equal(overriddenNode.symbol, 'reactor')
  assert.equal(overridden.sheets[0].candidates[0].code, 'reactor')
})

test('只回传识别结果实际引用的新定义，未用到的内置兜底不阻塞导入', () => {
  const source = dxf(
    frame +
      text('P0101', 300, 200, 'TAG') +
      text('离心泵', 300, 185, 'NAME') +
      line(300, 200, 400, 200, 'PIPE', 'P1')
  )
  const result = buildCadGraphics(source)
  assert.equal(result.sheets[0].scene.nodes[0].symbol, 'centrifugal-pump')
  assert.deepEqual(result.symbols.map((symbol) => symbol.code), ['centrifugal-pump'])
  assert.ok(!result.symbols.some((symbol) => symbol.code === 'jacketed-reactor'))

  const overridden = buildCadGraphics(source, { tagOverrides: { P0101: 'jacketed-reactor' } })
  assert.equal(overridden.sheets[0].scene.nodes[0].symbol, 'jacketed-reactor')
  assert.ok(overridden.symbols.some((symbol) => symbol.code === 'jacketed-reactor'))
})

test('没有标准图框时回落到整图，仍然能导入块图元', () => {
  const source = dxf(insert('球阀', 50, 80), valveBlock)
  const result = buildCadGraphics(source)
  assert.equal(result.sheets.length, 1)
  assert.equal(result.sheets[0].sheet.id, 'sheet-all')
  assert.equal(result.sheets[0].scene.nodes.length, 1)
})

test('设备族映射覆盖主要位号前缀，未知前缀落到容器', () => {
  assert.equal(equipmentCodeFor('R', '胺化反应釜'), 'reactor')
  assert.equal(equipmentCodeFor('R', '夹套反应釜'), 'jacketed-reactor')
  assert.equal(equipmentCodeFor('P', '二甲胺输送泵'), 'centrifugal-pump')
  assert.equal(equipmentCodeFor('P', '真空泵'), 'vacuum-pump')
  assert.equal(equipmentCodeFor('P', '计量泵'), 'dosing-pump')
  assert.equal(equipmentCodeFor('X', '板框压滤机'), 'plate-frame-press')
  assert.equal(equipmentCodeFor('V', '二甲胺储罐'), 'atmospheric-storage-tank')
  assert.equal(equipmentCodeFor('V', '中间罐'), 'vertical-tank')
  assert.equal(equipmentCodeFor('Z', '不明设备'), 'vertical-tank')
  assert.ok(CAD_BLOCK_SYMBOLS['球阀'])
})
