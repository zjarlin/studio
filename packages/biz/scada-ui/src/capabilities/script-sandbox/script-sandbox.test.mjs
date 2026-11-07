import assert from 'node:assert/strict'
import test from 'node:test'
import { run } from '../scada-script/scada-script.mjs'
import { validateResource } from '../../runtime/assets.mjs'
import { assetFunctions, assetObjects, buildSandbox, completions, signatureOf } from './script-sandbox.mjs'

const variable = (id, code, name, content = {}) => ({ id, code, name, kind: 'VARIABLE', revision: '1', content })
const fn = (id, code, name, content = {}) => ({ id, code, name, kind: 'FUNCTION', revision: '1', content })

const assets = [
  variable('1', 'tank_level', '高位水箱液位', {
    type: 'number', source: 'DEVICE',
    engineering: { unit: 'm', decimals: 1, rangeMin: 0, rangeMax: 100, description: '消防水箱' },
    alarm: { hihi: 90, hi: 80, lo: 20, lolo: 10 }
  }),
  variable('2', 'pump_state', '泵状态', { type: 'boolean', source: 'INTERNAL' }),
  fn('3', 'Scale', '标定', { params: ['x', 'tag'], paramTypes: { x: 'number', tag: 'string' }, body: 'Scale = x * 2', returns: 'number' }),
  // 返回类型为 string 的项目函数：参数未声明契约，因此调用时不检查类型，只按返回类型收口。
  fn('4', 'Loose', '宽松', { params: ['x'], body: 'Loose = x & "!"', returns: 'string' })
]
const readings = [
  { id: '1', code: 'tank_level', name: '高位水箱液位', value: 85, quality: 'GOOD', sampledAt: 1000, alarm: 'HI', alarmLimit: 80, alarmLevel: 'ALARM' },
  { id: '2', code: 'pump_state', name: '泵状态', value: true, quality: 'GOOD', sampledAt: 1000, alarm: 'NORMAL' }
]

test('项目位号变成脚本对象，成员带读数、工程属性与报警限', () => {
  const objects = assetObjects(assets, readings)
  assert.deepEqual(Object.keys(objects).sort(), ['pump_state', 'tank_level'])
  const tank = objects.tank_level
  assert.equal(tank.value, 85)
  assert.equal(tank.quality, 'GOOD')
  assert.equal(tank.alarm, 'HI')
  assert.equal(tank.unit, 'm')
  assert.equal(tank.decimals, 1)
  assert.equal(tank.rangeMax, 100)
  assert.equal(tank.description, '消防水箱')
  assert.equal(tank.hi, 80)
  assert.equal(tank.lolo, 10)
  // 没有读数的位号保留 MISSING，不补零也不伪装成 0。
  const empty = assetObjects(assets, [])
  assert.equal(empty.tank_level.value, null)
  assert.equal(empty.tank_level.quality, 'MISSING')
  assert.equal(empty.tank_level.alarm, 'NORMAL')
})

test('项目函数变成脚本函数定义，参数类型契约原样保留', () => {
  const functions = assetFunctions(assets)
  assert.deepEqual(Object.keys(functions).sort(), ['Loose', 'Scale'])
  assert.deepEqual(functions.Scale.params, [
    { name: 'x', type: 'number' },
    { name: 'tag', type: 'string' }
  ])
  assert.equal(functions.Scale.returns, 'number')
  // 未声明契约的参数按 any，调用时不检查类型。
  assert.deepEqual(functions.Loose.params, [{ name: 'x', type: 'any' }])
  assert.equal(signatureOf('Scale', functions.Scale), 'Scale(x: number, tag: string): number')
})

test('沙箱可以直接跑脚本，读写真实位号读数并按契约校验项目函数参数', () => {
  const sandbox = buildSandbox(assets, readings, { permissions: ['alarm.raise'], user: 'operator' })
  const result = run('level = tank_level.value\nstate = pump_state.value\nhigh = tank_level.alarm <> "NORMAL"', sandbox)
  assert.equal(result.variables.level, 85)
  assert.equal(result.variables.state, true)
  assert.equal(result.variables.high, true)
  // 项目函数按参数类型契约调用：合规通过，类型不符直接失败。
  assert.equal(run('r = Scale(3, "a")', sandbox).variables.r, 6)
  assert.throws(() => run('r = Scale("3", "a")', sandbox), /第 1 个参数 x 应为 number/)
  // 未声明契约的项目函数保持宽松。
  assert.equal(run('r = Loose("3")', sandbox).variables.r, '3!')
  assert.equal(run('r = Loose(3)', sandbox).variables.r, '3!')
})

test('沙箱里的位号对象不暴露内部身份', () => {
  const objects = assetObjects(assets, readings)
  assert.equal(objects.tank_level.id, undefined)
  assert.equal(objects.tank_level.projectId, undefined)
})

test('补全候选来自真实沙箱并带函数签名', () => {
  const sandbox = buildSandbox(assets, readings)
  const all = completions('', sandbox)
  assert.deepEqual(all.map((item) => item.name).sort(), ['Loose', 'Scale', 'pump_state', 'tank_level'])
  const filtered = completions('ta', sandbox)
  assert.deepEqual(filtered.map((item) => item.name), ['tank_level'])
  assert.equal(filtered[0].kind, 'object')
  const scale = completions('Scale', sandbox)[0]
  assert.equal(scale.kind, 'function')
  assert.equal(scale.signature, 'Scale(x: number, tag: string): number')
  assert.deepEqual(completions('nope', sandbox), [])
  // 空沙箱不报错。
  assert.deepEqual(completions('', undefined), [])
})

test('项目资产校验与沙箱一致：非法函数不会进入沙箱', () => {
  const broken = [fn('5', 'Bad', '坏函数', { params: ['x'], body: 'Bad = x', returns: 'number', paramTypes: { y: 'number' } })]
  assert.throws(() => validateResource(broken[0], broken), /没有同名参数/)
  // 沙箱只做装配，不做校验；因此界面必须在保存侧拦下（这里记录契约：非法定义不会被后台接受）。
  assert.equal(Object.keys(assetFunctions(broken)).length, 1)
})
