import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { effect } from 'vue'

const here = dirname(fileURLToPath(import.meta.url))
const registryPath = resolve(here, '../frontend/ui-skin/registry.ts')
const { UiSkinRegistry, setActiveUiSkinRegistry } = await import(pathToFileURL(registryPath).href)
const messagePath = resolve(here, '../frontend/ui-message/index.ts')
const { UiMessage } = await import(pathToFileURL(messagePath).href)

const button = { name: 'Button' }

test('注册、激活与切换皮肤按名称解析组件', () => {
  const skins = new UiSkinRegistry()
  const disposeA = skins.register({ name: 'a', components: { Button: button } })
  skins.register({ name: 'b', components: { Button: { name: 'OtherButton' } } })
  assert.equal(skins.active(), undefined)
  skins.activate('a')
  assert.equal(skins.active()?.components.Button, button)
  skins.activate('b')
  assert.equal(skins.active()?.components.Button.name, 'OtherButton')
  disposeA()
  assert.deepEqual(skins.list(), ['b'])
})

test('未注册的皮肤名清空当前皮肤，而不是沿用旧皮肤', () => {
  const skins = new UiSkinRegistry()
  skins.register({ name: 'a', components: { Button: button } })
  skins.activate('a')
  skins.activate('missing')
  assert.equal(skins.active(), undefined)
  assert.equal(skins.has('missing'), false)
})

test('installStyles 在激活时挂载、切走时卸载，重复激活同一皮肤不会重挂', () => {
  const events = []
  const skins = new UiSkinRegistry()
  skins.register({
    name: 'a',
    components: { Button: button },
    installStyles: () => {
      events.push('install')
      return () => events.push('uninstall')
    },
  })
  skins.activate('a')
  skins.activate('a')
  skins.activate('other')
  skins.dispose()
  assert.deepEqual(events, ['install', 'uninstall'])
})

test('注册表被移除时，当前激活的皮肤样式一并卸载', () => {
  const events = []
  const skins = new UiSkinRegistry()
  const dispose = skins.register({
    name: 'a',
    components: { Button: button },
    installStyles: () => {
      events.push('install')
      return () => events.push('uninstall')
    },
  })
  skins.activate('a')
  dispose()
  assert.deepEqual(events, ['install', 'uninstall'])
  assert.equal(skins.active(), undefined)
})


test('组合式读取会随皮肤注册和切换重新计算', async () => {
  const skins = new UiSkinRegistry()
  let currentName
  const stop = effect(() => {
    currentName = skins.active()?.components.Button?.name
  })

  skins.register({ name: 'a', components: { Button: { name: 'ButtonA' } } })
  skins.activate('a')
  await Promise.resolve()
  assert.equal(currentName, 'ButtonA')

  skins.register({ name: 'b', components: { Button: { name: 'ButtonB' } } })
  skins.activate('b')
  await Promise.resolve()
  assert.equal(currentName, 'ButtonB')

  stop()
})


test('皮肤描述按顺序列出并随注册表响应变化', async () => {
  const skins = new UiSkinRegistry()
  let options = []
  const stop = effect(() => {
    options = skins.descriptors()
  })

  skins.register({ name: 'b', label: 'Beta', order: 20, components: { Button: button } })
  skins.register({ name: 'a', label: 'Alpha', order: 10, components: { Button: button } })
  await Promise.resolve()
  assert.deepEqual(options.map(({ name, label }) => ({ name, label })), [
    { name: 'a', label: 'Alpha' },
    { name: 'b', label: 'Beta' },
  ])

  skins.activate('a')
  await Promise.resolve()
  assert.equal(options[0].active, true)
  stop()
})


test('无头包源码不依赖具体视觉库', () => {
  const frontend = resolve(here, '../frontend')
  const files = []
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.(?:vue|ts|tsx|mjs)$/.test(entry.name)) files.push(path)
    }
  }
  walk(frontend)
  const forbidden = /from\s+['"](?:element-plus|@element-plus\/[^'"]+|@zjarlin\/scada-blender-ui(?:\/[^'"]*)?)['"]/g
  const violations = files.flatMap((file) => {
    const matches = [...readFileSync(file, 'utf8').matchAll(forbidden)].map((match) => match[0])
    return matches.map((match) => `${file.slice(frontend.length + 1)}: ${match}`)
  })
  assert.deepEqual(violations, [])
})


test('命令式消息通过当前皮肤服务转发，注册表释放后明确报错', () => {
  const calls = []
  const skins = new UiSkinRegistry()
  const service = {
    success: (...args) => calls.push(['success', ...args]),
    warning: () => {},
    error: () => {},
    info: () => {},
    closeAll: () => {},
  }
  skins.register({ name: 'a', label: 'A', components: {}, services: { Message: service } })
  skins.activate('a')
  setActiveUiSkinRegistry(skins)

  UiMessage.success('已保存', { duration: 1000 })
  assert.deepEqual(calls, [['success', '已保存', { duration: 1000 }]])

  skins.dispose()
  assert.throws(() => UiMessage.info('不会送达'), /UiSkinPlugin/)
})
