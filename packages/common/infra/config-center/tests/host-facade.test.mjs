import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_SETTINGS,
  appConfig,
  reloadSettings,
  resetSettings,
  resolveAssetUrl,
  settings,
  settingsSaveState
} from '../frontend/shell/host.ts'
import { createDefaultSettings } from '../frontend/shell/preferences.ts'

// 门面必须能在**没有容器**时独立求值：单测、独立预览、截图夹具都在 `app.mount()` 之前
// 就 import 它。这也守住「默认值只有一份」—— fallback bean 与 createShellConfiguration()
// 必须由同一个 createDefaultSettings() 派生。
test('未装配时门面回落到配置中心自己的默认 bean', () => {
  assert.deepEqual(settings, createDefaultSettings(DEFAULT_APP_CONFIG))
  assert.deepEqual(DEFAULT_SETTINGS, createDefaultSettings(DEFAULT_APP_CONFIG))
  assert.equal(appConfig.appId, DEFAULT_APP_CONFIG.appId)
  assert.equal(appConfig.title, DEFAULT_APP_CONFIG.title)
  assert.deepEqual(settingsSaveState, { value: 'saved' })
  assert.equal(resolveAssetUrl('/logo.svg'), '/logo.svg')
  // 与生产同一个解析器：站内相对路径补 `basePath`，外部地址原样透传。
  assert.equal(resolveAssetUrl('logo.svg'), '/logo.svg')
  assert.equal(resolveAssetUrl('https://cdn.example.com/a.png'), 'https://cdn.example.com/a.png')
})

test('resetSettings 回到同一份默认值，reloadSettings 不抛错', async () => {
  const original = { ...settings }
  settings.title = '被页面改过'
  settings.dark = true
  resetSettings()
  assert.deepEqual(settings, createDefaultSettings(DEFAULT_APP_CONFIG))
  assert.equal(settings.title, original.title)
  await reloadSettings()
})
