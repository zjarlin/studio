import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createShellConfiguration } from '../frontend/shell/browser-platform.ts'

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
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key)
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

const persistence = {
  async load() { return null },
  async save() {},
}

const create = (overrides = {}, persistenceOverride = persistence) => {
  const instance = createShellConfiguration({ ...build, ...overrides }, persistenceOverride)
  instances.push(instance)
  return instance
}

test('缺少远端持久化实现时直接抛错，不允许退回浏览器缓存', () => {
  assert.throws(() => createShellConfiguration(build), /SettingsPersistencePort/)
  assert.throws(() => createShellConfiguration(build, null), /SettingsPersistencePort/)
})

test('跨域后端没有配置行时保留部署文件的外观与 API 地址', async () => {
  const apiBase = 'https://api.example.test/v2'
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${apiBase}/system/app-config`)
    assert.equal(init.credentials, 'omit')
    return Response.json({})
  }
  const config = create({ apiBase, runtimeDefaults: { showFooter: true, themeColor: '#112233' } })
  await config.initializeConfigurationCenter()
  assert.equal(config.configurationCenterState().loaded, true)
  assert.equal(config.appConfig.apiBase, apiBase)
  assert.equal(config.settings.themeColor, '#112233')
  assert.equal(config.settings.showFooter, true)
})

test('配置加载单飞并保持端口对象身份，远端可以更新业务 API 地址', async () => {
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
  assert.equal(config.appConfig.apiBase, '/foreign')
})

test('登录说明：默认留空，旧部署和缓存中的成对默认文案不再占位', async () => {
  const login = {
    heroDescription: '在这里，高效开启每一天的工作。',
    formDescription: '请输入您的账号和密码',
    heroTitle: '值班室',
    showTenant: true
  }
  globalThis.fetch = async () => Response.json({ login })
  stored.set('admin-shell:example:settings:v1:shared', JSON.stringify({ login }))
  const config = create()
  assert.equal(config.appConfig.login.heroDescription, '')
  assert.equal(config.appConfig.login.formDescription, '')
  await config.initializeConfigurationCenter()
  for (const source of [config.appConfig.login, config.settings.login]) {
    assert.equal(source.heroDescription, '')
    assert.equal(source.formDescription, '')
    assert.equal(source.heroTitle, login.heroTitle)
    assert.equal(source.showTenant, true)
  }
})

test('登录说明：保留自定义部署文案和部分修改的个人偏好', async () => {
  const login = { heroDescription: '维护通知', formDescription: '使用工号登录' }
  globalThis.fetch = async () => Response.json({ login })
  const preferred = { heroDescription: '在这里，高效开启每一天的工作。', formDescription: '使用工作账号' }
  stored.set('admin-shell:example:settings:v1:shared', JSON.stringify({ login: preferred }))
  const config = create()
  await config.initializeConfigurationCenter()
  assert.equal(config.appConfig.login.heroDescription, login.heroDescription)
  assert.equal(config.appConfig.login.formDescription, login.formDescription)
  assert.equal(config.settings.login.heroDescription, preferred.heroDescription)
  assert.equal(config.settings.login.formDescription, preferred.formDescription)
})

test('偏好按应用隔离，历史脏类型和未知键不进入配置', async () => {
  stored.set('admin-shell:example:settings:v1:shared', JSON.stringify({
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
  const snapshot = stored.get('admin-shell:example:settings:v1:shared')
  config.dispose()
  config.settings.title = 'Disposed'
  assert.equal(stored.get('admin-shell:example:settings:v1:shared'), snapshot)
})

test('浏览器缓存不可用时只告警，不影响服务器保存', async (t) => {
  const warnings = t.mock.method(console, 'warn', () => {})
  const config = create()
  await config.initializeConfigurationCenter()
  const remove = globalThis.localStorage.removeItem
  globalThis.localStorage.removeItem = () => { throw new Error('quota') }
  config.settings.title = 'Unsaved'
  assert.equal(config.settings.title, 'Unsaved')
  assert.equal(config.settingsSaveState.value, 'saved')
  assert.equal(warnings.mock.callCount(), 1)
  globalThis.localStorage.removeItem = remove
  config.settings.title = 'Saved'
  assert.equal(config.settingsSaveState.value, 'saved')
})

test('插件配置按命名空间注册、参与远端快照并可从远端恢复', async () => {
  const saved = []
  const config = createShellConfiguration(build, {
    async load() {
      return { title: 'Remote', custom: { demo: { density: 'compact' } } }
    },
    async save(value, identity) {
      saved.push({ value, identity })
    },
    cacheKey: () => 'user-7'
  })
  instances.push(config)
  const demo = config.customConfig({
    id: 'demo',
    defaults: { density: 'comfortable', enabled: true }
  })
  assert.throws(() => config.customConfig({ id: 'demo', defaults: {} }), /设置命名空间重复注册/)
  await config.initializeConfigurationCenter()
  assert.deepEqual({ ...demo.value }, { density: 'compact', enabled: true })
  demo.update({ density: 'cozy', enabled: 'invalid', unknown: 'discard' })
  await new Promise((resolve) => setTimeout(resolve, 450))
  const snapshot = saved.at(-1)
  assert.equal(snapshot.identity, 'user-7')
  assert.deepEqual(snapshot.value.custom.demo, { density: 'cozy', enabled: true })
  assert.equal(snapshot.value.title, 'Remote')
})

test('配置中心先初始化时仍能接管后到插件的配置，卸载后注销但保留快照', async () => {
  const saved = []
  const config = createShellConfiguration(build, {
    async load() {
      return { custom: { late: { density: 'compact', enabled: false } } }
    },
    async save(value) {
      saved.push(value)
    },
    cacheKey: () => 'user-late'
  })
  instances.push(config)
  await config.initializeConfigurationCenter()

  const late = config.customConfig({
    id: 'late',
    defaults: { density: 'comfortable', enabled: true }
  })
  assert.deepEqual({ ...late.value }, { density: 'compact', enabled: false })

  late.dispose()
  late.update({ density: 'ignored' })
  config.settings.title = 'after-uninstall'
  await new Promise((resolve) => setTimeout(resolve, 450))
  assert.deepEqual(saved.at(-1).custom.late, { density: 'compact', enabled: false })

  const restored = config.customConfig({
    id: 'late',
    defaults: { density: 'comfortable', enabled: true }
  })
  assert.deepEqual({ ...restored.value }, { density: 'compact', enabled: false })
})

test('登录身份变化后重新加载对应账号的远端偏好', async () => {
  let identity = 'user-1'
  const config = createShellConfiguration(build, {
    async load() {
      return { title: identity === 'user-1' ? '甲' : '乙' }
    },
    async save() {},
    cacheKey: () => identity
  })
  instances.push(config)
  await config.initializeConfigurationCenter()
  assert.equal(config.settings.title, '甲')
  identity = 'user-2'
  await config.reloadSettings()
  assert.equal(config.settings.title, '乙')
})

test('远端偏好命中时清理本机残留缓存', async () => {
  stored.set('admin-shell:example:settings:v1:user-1', JSON.stringify({ title: '旧本机标题' }))
  const config = createShellConfiguration(build, {
    async load() {
      return { title: '远端标题' }
    },
    async save() {},
    cacheKey: () => 'user-1'
  })
  instances.push(config)
  await config.initializeConfigurationCenter()
  assert.equal(config.settings.title, '远端标题')
  assert.equal(stored.has('admin-shell:example:settings:v1:user-1'), false)
})

test('账号切换期间忽略旧身份迟到的远端偏好', async () => {
  let identity = 'user-1'
  let releaseOld
  const config = createShellConfiguration(build, {
    async load() {
      if (identity === 'user-1') {
        return new Promise((resolve) => {
          releaseOld = () => resolve({ title: '旧账号' })
        })
      }
      return { title: '新账号' }
    },
    async save() {},
    cacheKey: () => identity,
  })
  instances.push(config)

  const oldLoad = config.reloadSettings()
  identity = 'user-2'
  await config.reloadSettings()
  assert.equal(config.settings.title, '新账号')

  releaseOld()
  await oldLoad
  assert.equal(config.settings.title, '新账号')
})

test('匿名用户远端没有偏好时迁移本机缓存并清理残留', async () => {
  let saved = 0
  globalThis.fetch = async () => Response.json({})
  stored.set('admin-shell:example:settings:v1:anonymous', JSON.stringify({ title: '旧本机标题' }))
  const config = createShellConfiguration(build, {
    async load() {
      return null
    },
    async save() {
      saved += 1
    },
    cacheKey: () => 'anonymous'
  })
  instances.push(config)
  await config.initializeConfigurationCenter()
  assert.equal(config.settings.title, '旧本机标题')
  assert.equal(saved, 1)
  assert.equal(stored.has('admin-shell:example:settings:v1:anonymous'), false)
})

test('登录账号远端没有偏好时迁移本机缓存并清理残留', async () => {
  let saved = 0
  stored.set('admin-shell:example:settings:v1:user-1', JSON.stringify({ title: '本机草稿' }))
  const config = createShellConfiguration(build, {
    async load() {
      return null
    },
    async save() {
      saved += 1
    },
    cacheKey: () => 'user-1'
  })
  instances.push(config)
  await config.initializeConfigurationCenter()
  assert.equal(config.settings.title, '本机草稿')
  assert.equal(saved, 1)
  assert.equal(stored.has('admin-shell:example:settings:v1:user-1'), false)
})
