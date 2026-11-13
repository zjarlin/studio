import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createShellConfiguration } from './application.ts'

const build = {
  appId: 'example', basePath: '/console/', apiBase: '/admin-api',
  dataMode: 'api', runtimeConfigPath: '/system/app-config', title: 'Example'
}
let stored, css, classes, favicon, restores, instances

beforeEach(() => {
  stored = new Map()
  css = new Map()
  classes = new Map()
  favicon = { href: '' }
  restores = []
  instances = []
  const replace = (key, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
    restores.push(() => descriptor
      ? Object.defineProperty(globalThis, key, descriptor)
      : delete globalThis[key])
  }
  replace('localStorage', {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value)
  })
  replace('document', {
    documentElement: {
      classList: { toggle: (key, value) => classes.set(key, value) },
      style: { setProperty: (key, value) => css.set(key, value) }
    },
    querySelector: () => favicon
  })
  replace('fetch', async () => new Response(JSON.stringify({ title: 'Remote', themeColor: '#123456' })))
})

afterEach(() => {
  for (const instance of instances) {
    instance.dispose()
  }
  for (const restore of restores.reverse()) {
    restore()
  }
})

const create = (overrides = {}) => {
  const instance = createShellConfiguration({ ...build, ...overrides })
  instances.push(instance)
  return instance
}

test('配置加载单飞并保持端口对象身份，远端不能改变构建期寻址', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({ title: 'Remote', appId: 'foreign', apiBase: '/foreign' }))
  }
  const config = create()
  const original = config.appConfig
  const first = config.initializeConfigurationCenter()
  assert.equal(first, config.initializeConfigurationCenter())
  await first
  assert.equal(calls, 1)
  assert.equal(config.appConfig, original)
  assert.equal(config.appConfig.title, 'Remote')
  assert.equal(config.appConfig.appId, 'example')
  assert.equal(config.appConfig.apiBase, '/admin-api')
})

test('偏好按应用隔离，历史脏类型和未知键不进入配置', async () => {
  stored.set('admin-shell:example:settings:v1', JSON.stringify({
    title: 'Preferred', dark: true, showLogo: 'false', unknown: 'discard', login: {}
  }))
  const first = create()
  const second = create({ appId: 'another' })
  await first.initializeConfigurationCenter()
  await second.initializeConfigurationCenter()
  assert.equal(first.settings.title, 'Preferred')
  assert.equal(first.settings.dark, true)
  assert.equal(first.settings.showLogo, true)
  assert.equal(first.settings.unknown, undefined)
  assert.deepEqual(first.settings.login, first.appConfig.login)
  assert.equal(second.settings.title, 'Remote')
  assert.equal(second.settings.dark, false)
  assert.notEqual(first.settings, second.settings)
})

test('主题与favicon应用到页面，外部资源保持原地址', async () => {
  const config = create()
  await config.initializeConfigurationCenter()
  assert.equal(css.get('--el-color-primary'), '#123456')
  assert.equal(classes.get('light'), true)
  assert.equal(favicon.href, '/console/logo.svg')
  config.settings.dark = true
  config.settings.logo = '//cdn.example.test/logo.svg'
  assert.equal(classes.get('dark'), true)
  assert.equal(classes.get('light'), false)
  assert.equal(favicon.href, '//cdn.example.test/logo.svg')
  assert.equal(config.resolveAssetUrl('data:font/woff2;base64,AA'), 'data:font/woff2;base64,AA')
  assert.equal(config.resolveAssetUrl('/local.svg'), '/console/local.svg')
})

test('恢复默认采用已加载远端值，dispose停止后续持久化', async () => {
  const config = create()
  await config.initializeConfigurationCenter()
  config.settings.title = 'Edited'
  config.resetSettings()
  assert.equal(config.settings.title, 'Remote')
  const snapshot = stored.get('admin-shell:example:settings:v1')
  config.dispose()
  config.settings.title = 'Disposed'
  assert.equal(stored.get('admin-shell:example:settings:v1'), snapshot)
})

test('存储失败保留内存设置并暴露错误，恢复后可再次保存', async (t) => {
  const warnings = t.mock.method(console, 'warn', () => {})
  const config = create()
  await config.initializeConfigurationCenter()
  const save = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => { throw new Error('quota') }
  config.settings.title = 'Unsaved'
  assert.equal(config.settings.title, 'Unsaved')
  assert.equal(config.settingsSaveState.value, 'error')
  assert.equal(warnings.mock.callCount(), 1)
  globalThis.localStorage.setItem = save
  config.settings.title = 'Saved'
  assert.equal(config.settingsSaveState.value, 'saved')
})
