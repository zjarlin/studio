import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PANEL_DEFAULTS,
  applyPanelData,
  applyPanelVisibility,
  applySetPanel,
  applySetPanels,
  definePanel,
  panelInitPos,
  panelOffset,
  visiblePanels
} from './panel.mjs'

// 白皮书 §5.7.3：3D 内置面板可融合窗口/模板，按模型挂载，批量显示隐藏与数据下发。
// 字段名与语义对齐 RealSCADA（见 /opt/realscada-target/refs/3d-contract.md §3.3）。

test('面板定义要求挂载模型名并补默认值', () => {
  const panel = definePanel({ attach: 'pump-1', wintitle: '1号泵' })
  assert.equal(panel.attach, 'pump-1')
  assert.equal(panel.wintitle, '1号泵')
  assert.equal(panel.show, true)
  assert.deepEqual(panel.vals, {})
  assert.equal(panel.templatename, PANEL_DEFAULTS.templatename)
  assert.throws(() => definePanel({}), /缺少挂载模型名/)
  assert.throws(() => definePanel({ attach: 'p1', unknow: 1 }), /未知面板字段/)
  assert.throws(() => definePanel({ attach: 'p1', width: 0 }), /必须为正数/)
})

test('setPanel 按挂载模型覆盖，其余面板保留', () => {
  const first = definePanel({ attach: 'a', wintitle: 'A' })
  const second = definePanel({ attach: 'b', wintitle: 'B' })
  let panels = applySetPanel([], first)
  panels = applySetPanel(panels, second)
  assert.deepEqual(panels.map((p) => p.attach), ['a', 'b'])
  panels = applySetPanel(panels, { attach: 'a', wintitle: 'A2', show: false })
  assert.equal(panels.length, 2)
  assert.equal(panels.find((p) => p.attach === 'a').wintitle, 'A2')
  assert.equal(panels.find((p) => p.attach === 'a').show, false)
})

test('setPanels 整体替换', () => {
  const panels = applySetPanels([], [{ attach: 'x' }, { attach: 'y' }])
  assert.deepEqual(panels.map((p) => p.attach), ['x', 'y'])
  assert.throws(() => applySetPanels([], 'nope'), /必须是数组/)
})

test('changePanelData 按挂载模型合并数据，未命中面板原样保留', () => {
  const panels = [definePanel({ attach: 'a', vals: { flow: 1 } }), definePanel({ attach: 'b', vals: { flow: 2 } })]
  const next = applyPanelData(panels, [{ attach: 'a', vals: { flow: 9, level: 3 } }])
  assert.deepEqual(next[0].vals, { flow: 9, level: 3 })
  assert.deepEqual(next[1].vals, { flow: 2 })
  assert.throws(() => applyPanelData(panels, [{ vals: {} }]), /缺少挂载模型名/)
})

test('showAllPanels/hideAllPanels：空数组表示全部面板', () => {
  const panels = [definePanel({ attach: 'a', show: true }), definePanel({ attach: 'b', show: true })]
  assert.deepEqual(applyPanelVisibility(panels, [], false).map((p) => p.show), [false, false])
  assert.deepEqual(applyPanelVisibility(panels, ['a'], false).map((p) => p.show), [false, true])
  assert.deepEqual(applyPanelVisibility(panels, [], true).map((p) => p.show), [true, true])
  assert.deepEqual(visiblePanels(applyPanelVisibility(panels, ['a'], false)).map((p) => p.attach), ['b'])
})

test('面板初始位置抬到模型上表面之上（高度一半 + 2）', () => {
  assert.deepEqual(panelInitPos([1, 2, 3], [4, 10, 4]), [1, 9, 3])
  assert.throws(() => panelInitPos([1, 2], [4, 10, 4]), /三元组/)
  assert.throws(() => panelInitPos([1, 2, 3], [4, 10]), /三元组/)
})

test('面板跟随模型：位置换算为相对挂载模型的偏移', () => {
  const panel = definePanel({ attach: 'a', x: 5, y: 7, z: 9 })
  assert.deepEqual(panelOffset(panel, [1, 2, 3]), { attach: 'a', offset: [4, 5, 6] })
})
