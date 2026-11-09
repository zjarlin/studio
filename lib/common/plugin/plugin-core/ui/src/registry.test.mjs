import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPluginSet,
  clearKernel,
  enabledPluginIds,
  isPluginEnabled,
  listPlugins,
  pluginOfAsset,
  registerPlugin,
  registeredPluginIds,
  resolveAsset,
  resolveAssets,
  subscribeKernel,
  unregisterPlugin
} from './registry.mjs'

const plugin = (id, assets, extra = {}) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets,
  ...extra
})

const asset = (kind, key, payload, revision = 'r1') => ({ kind, key, revision, payload })

test('注册后按资产种类与标识解析归属', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [asset('page', 'equipment.list', { title: '设备' })]))

  assert.deepEqual(registeredPluginIds(), ['equipment'])
  assert.equal(pluginOfAsset('page', 'equipment.list'), 'equipment')
  assert.equal(resolveAsset('page', 'equipment.list').asset.payload.title, '设备')
  assert.equal(resolveAsset('MISSING_KIND', 'equipment.list'), undefined)
  assert.equal(resolveAssets('page').length, 1)
})

test('同一资产不能由两个插件声明', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [asset('page', 'shared.page', {})]))

  assert.throws(
    () => registerPlugin(plugin('product', [asset('page', 'shared.page', {})])),
    /资产 page\/shared.page 已由插件 equipment 声明/
  )
})

test('相同修订号重复注册视为无变更', () => {
  clearKernel()
  const descriptor = plugin('equipment', [asset('page', 'equipment.list', {})])

  assert.equal(registerPlugin(descriptor), 'installed')
  assert.equal(registerPlugin(descriptor), 'unchanged')
})

test('修订号变化触发热更新并通知订阅者', () => {
  clearKernel()
  registerPlugin(plugin('branding', [asset('branding', 'brand.app', { title: '旧标题' })]))
  let notifications = 0
  const release = subscribeKernel(() => { notifications += 1 })

  const result = registerPlugin(
    plugin('branding', [asset('branding', 'brand.app', { title: '新标题' })], { revision: 'r2' })
  )

  assert.equal(result, 'updated')
  assert.equal(notifications, 1)
  assert.equal(resolveAsset('branding', 'brand.app').asset.payload.title, '新标题')
  release()
})

test('整体热更新返回变更集', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [asset('page', 'equipment.list', {})]))
  registerPlugin(plugin('legacy', [asset('page', 'legacy.list', {})]))

  const result = applyPluginSet([
    plugin('equipment', [asset('page', 'equipment.list', {})], { revision: 'r2' }),
    plugin('fault-repair', [asset('page', 'fault.report', {})])
  ])

  assert.equal(result.ok, true)
  assert.deepEqual(result.updated, ['equipment'])
  assert.deepEqual(result.added, ['fault-repair'])
  assert.deepEqual(result.removed, ['legacy'])
  assert.deepEqual(registeredPluginIds(), ['equipment', 'fault-repair'])
})

test('依赖缺失时整体更新被阻断且目录保持原状', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [asset('page', 'equipment.list', {})]))

  const result = applyPluginSet([
    plugin('equipment', [asset('page', 'equipment.list', {})]),
    plugin('fault-repair', [asset('page', 'fault.report', {})], { requires: ['missing'] })
  ])

  assert.equal(result.ok, false)
  assert.ok(result.errors.includes('插件 fault-repair 缺少依赖：missing'))
  assert.deepEqual(registeredPluginIds(), ['equipment'])
})

test('被依赖插件不能卸载', () => {
  clearKernel()
  registerPlugin(plugin('project', [asset('api', 'project.api', {})]))
  registerPlugin(
    plugin('equipment', [asset('page', 'equipment.list', {})], { requires: ['project'] })
  )

  assert.throws(() => unregisterPlugin('project'), /插件 project 仍被依赖，不能卸载：equipment/)
  assert.deepEqual(registeredPluginIds(), ['equipment', 'project'])
})

test('清单非法时报中文错误', () => {
  clearKernel()

  assert.throws(
    () => registerPlugin(plugin('', [])),
    /插件校验失败：插件缺少标识/
  )
  assert.throws(
    () => registerPlugin(plugin('equipment', [asset('page', '')])),
    /插件 equipment 的 page 资产缺少标识/
  )
  assert.deepEqual(listPlugins(), [])
})

test('停用插件仍装载但不贡献资产', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [asset('menu', '/Equipment', { title: '设备管理' })], { enabled: true }))
  registerPlugin(plugin('power', [asset('menu', '/MeterReading', { title: '智慧电力' })], { enabled: false }))

  assert.deepEqual(registeredPluginIds(), ['equipment', 'power'])
  assert.deepEqual(enabledPluginIds(), ['equipment'])
  assert.equal(isPluginEnabled('power'), false)
  assert.equal(pluginOfAsset('menu', '/MeterReading'), undefined)
  assert.equal(resolveAsset('menu', '/MeterReading'), undefined)
  assert.deepEqual(resolveAssets('menu').map((entry) => entry.pluginId), ['equipment'])
})

test('停用不改变资产归属：冲突仍按全部已装载插件判定', () => {
  clearKernel()
  registerPlugin(plugin('power', [asset('menu', '/MeterReading', { title: '智慧电力' })], { enabled: false }))

  assert.throws(
    () => registerPlugin(plugin('other', [asset('menu', '/MeterReading', { title: '重复' })])),
    /资产 menu\/MeterReading 已由插件 power 声明/
  )
})

test('重新启用停用插件后资产立即可解析', () => {
  clearKernel()
  registerPlugin(plugin('power', [asset('menu', '/MeterReading', { title: '智慧电力' })], { enabled: false }))
  assert.equal(resolveAsset('menu', '/MeterReading'), undefined)

  registerPlugin(plugin('power', [asset('menu', '/MeterReading', { title: '智慧电力' })], { enabled: true, revision: 'r2' }))

  assert.equal(resolveAsset('menu', '/MeterReading').pluginId, 'power')
  assert.deepEqual(enabledPluginIds(), ['power'])
})
