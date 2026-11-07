import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALL_INIT_DEFAULTS,
  COMMAND_TYPES,
  EXEC_TYPES,
  commandName,
  decodeCommand,
  dispatchCommand,
  encodeCommand,
  execName,
  normalizeAllInit,
  normalizeCommand,
  normalizeExecCommand
} from './commands.mjs'

// 白皮书 §5.7.3：3D 组件的 doCommand/execCommand 命令协议。
// 命令号与字段名逐字对齐 RealSCADA（见 /opt/realscada-target/refs/3d-contract.md）。

test('命令号表与随包 Three.js 应用分派一致', () => {
  assert.equal(COMMAND_TYPES.PLAY_ANIMA, 3)
  assert.equal(COMMAND_TYPES.SET_SCENE_FIRST, 13)
  assert.equal(COMMAND_TYPES.SET_PANEL, 18)
  assert.equal(COMMAND_TYPES.CHANGE_PANEL_DATA, 22)
  assert.equal(COMMAND_TYPES.SET_VISIBLE, 31)
  assert.equal(COMMAND_TYPES.PLAY_HISTORY, 32)
  assert.equal(COMMAND_TYPES.CHANGE_CONTROL_TYPE, 35)
  assert.equal(COMMAND_TYPES.ALL_INIT, 37)
  assert.equal(EXEC_TYPES.GET_SCENE_INFO, 10)
  assert.equal(EXEC_TYPES.GET_PANEL_INIT_POS, 20)
})

test('命令号可反查名称，未知命令返回 null', () => {
  assert.equal(commandName(37), 'ALL_INIT')
  assert.equal(commandName(999), null)
  assert.equal(execName(20), 'GET_PANEL_INIT_POS')
  assert.equal(execName(7), null)
})

test('未知命令被显式拒绝而非静默丢弃', () => {
  assert.throws(() => normalizeCommand({ type: 999 }), /未知 3D 命令/)
  assert.throws(() => normalizeExecCommand({ type: 7 }), /未知 3D exec 命令/)
})

test('动画命令要求非空名称数组', () => {
  assert.deepEqual(normalizeCommand({ type: 3, names: ['run'] }).names, ['run'])
  assert.throws(() => normalizeCommand({ type: 3, names: [] }), /不能为空数组/)
  assert.throws(() => normalizeCommand({ type: 4 }), /必须是数组/)
})

test('相机命令要求位置与目标三元组，平滑命令默认 1000ms', () => {
  const scene = normalizeCommand({ type: 11, position: [1, 2, 3], controlTarget: [0, 0, 0] })
  assert.deepEqual(scene.position, [1, 2, 3])
  const smooth = normalizeCommand({ type: 12, position: [1, 2, 3], controlTarget: [0, 0, 0] })
  assert.equal(smooth.duration, 1000)
  const custom = normalizeCommand({ type: 12, position: [1, 2, 3], controlTarget: [0, 0, 0], duration: 400 })
  assert.equal(custom.duration, 400)
  assert.throws(() => normalizeCommand({ type: 11, position: [1, 2], controlTarget: [0, 0, 0] }), /三元组/)
  assert.throws(() => normalizeCommand({ type: 12, position: [1, 2, 3], controlTarget: [0, 0, 0], duration: 0 }), /必须为正数/)
})

test('面板命令区分单个/批量/数据更新/全部显示隐藏', () => {
  assert.equal(normalizeCommand({ type: 18, panel: '{"attach":"p1"}' }).panel, '{"attach":"p1"}')
  assert.equal(normalizeCommand({ type: 19, panelList: [{ attach: 'p1' }] }).panelList.length, 1)
  assert.equal(normalizeCommand({ type: 22, panelData: [{ attach: 'p1', vals: { v: 1 } }] }).panelData.length, 1)
  // 空数组表示「全部面板」，因此允许为空。
  assert.deepEqual(normalizeCommand({ type: 24, attach: [] }).attach, [])
  assert.deepEqual(normalizeCommand({ type: 25, attach: ['p1'] }).attach, ['p1'])
  assert.throws(() => normalizeCommand({ type: 19 }), /必须是数组/)
})

test('可见性与轨迹命令保持原字段名', () => {
  const visible = normalizeCommand({ type: 31, names: ['m1'], visible: false })
  assert.equal(visible.visible, false)
  const history = normalizeCommand({ type: 32, list: [[0, 0, 0], [1, 1, 1]] })
  assert.equal(history.list.length, 2)
  assert.throws(() => normalizeCommand({ type: 32, list: [[0, 0]] }), /三元组/)
})

test('控制模式切换携带角色位置与模型路径', () => {
  const command = normalizeCommand({ type: 35, control: 3, position: [0, 0, 25], characterPath: 'image/Xbot.glb' })
  assert.equal(command.control, 3)
  assert.equal(command.characterPath, 'image/Xbot.glb')
})

test('allInit 默认值与随包应用状态一致', () => {
  assert.equal(ALL_INIT_DEFAULTS.bgColor, '#FFF')
  assert.deepEqual(ALL_INIT_DEFAULTS.light, [0.4, 0.4])
  assert.deepEqual(ALL_INIT_DEFAULTS.ground.size, [50, 50])
  assert.equal(ALL_INIT_DEFAULTS.far, 2000)
  assert.equal(ALL_INIT_DEFAULTS.characterPath, 'image/Xbot.glb')
  assert.deepEqual(ALL_INIT_DEFAULTS.thirdPersonPosition, [0, 0, 25])
  assert.equal(ALL_INIT_DEFAULTS.showGrid, false)
  assert.equal(ALL_INIT_DEFAULTS.showHelper, true)
})

test('allInit 合并默认值并拒绝未知字段', () => {
  const init = normalizeAllInit({ bgColor: '#123456', ground: { show: false, size: [10, 10] } })
  assert.equal(init.bgColor, '#123456')
  assert.equal(init.ground.show, false)
  assert.equal(init.showHelper, true)
  assert.throws(() => normalizeAllInit({ bgColour: '#fff' }), /未知字段/)
  assert.throws(() => normalizeAllInit({ ground: { show: true, size: [1] } }), /二元组/)
})

test('编解码往返一致，非法 JSON 与未知命令都报错', () => {
  const text = encodeCommand({ type: 5, name: 'pump-1', moveCamera: true })
  const decoded = decodeCommand(text)
  assert.equal(decoded.command, 'SELECT_COMPONENT')
  assert.equal(decoded.component, 'pump-1')
  assert.throws(() => decodeCommand('{oops'), /不是合法 JSON/)
  assert.throws(() => decodeCommand('{"type":999}'), /未知 3D 命令/)
})

test('分派结果给出宿主可执行的动作名', () => {
  const dispatched = dispatchCommand({ type: 6 })
  assert.deepEqual(dispatched.actions, ['UNSELECT_COMPONENT'])
  assert.equal(dispatched.command, 'UNSELECT_COMPONENT')
})
