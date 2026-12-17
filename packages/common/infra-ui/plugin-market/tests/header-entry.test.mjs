import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const source = (relative) =>
  readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')

test('插件市场入口是可卸载的默认启用插件，并向中性顶栏槽位贡献组件', () => {
  const entry = source('frontend/header-entry.ts')
  assert.match(entry, /HeaderContribution/)
  assert.match(entry, /ctx\.di\.contribute\(\s*HeaderContribution/)
  assert.match(entry, /defaultEnabled:\s*true/)
  assert.doesNotMatch(entry, /builtIn:\s*true/)
  assert.match(entry, /id:\s*PLUGIN_MARKET_HEADER_ID/)
  assert.match(entry, /PluginMarketLauncher/)
})

test('市场 ./di 在 installBuiltIns 前登记入口插件', () => {
  const di = source('frontend/di.ts')
  const registerAt = di.indexOf('createPluginMarketRegistration(pluginMarketHeaderManifest)')
  const installAt = di.indexOf('!.installBuiltIns()')
  assert.ok(registerAt >= 0, '缺少入口插件登记')
  assert.ok(installAt > registerAt, '入口插件必须在 installBuiltIns 之前登记')
})

test('布局包不再承接插件市场入口，顶栏消费中性 HeaderContribution', () => {
  const layoutDi = readFileSync(
    new URL('../../layout/frontend/di.ts', import.meta.url),
    'utf8'
  )
  assert.doesNotMatch(layoutDi, /PluginMarketHeaderCompiletimePlugin/)
  assert.doesNotMatch(layoutDi, /PluginMarketLauncher/)
  const adminLayout = readFileSync(
    new URL('../../layout/frontend/shell/AdminLayout.vue', import.meta.url),
    'utf8'
  )
  assert.match(adminLayout, /HeaderContribution/)
  assert.match(adminLayout, /@zjarlin\/ui-ports\/host/)
})
