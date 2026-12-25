import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const mod = await import(pathToFileURL(resolve(here, '../frontend/ui-skin/loading.ts')).href)
const { createLoadingDirective, normalizeLoadingOptions } = mod

function makeElement() {
  const attributes = new Map()
  return {
    style: {},
    attributes,
    children: [],
    setAttribute(name, value) { attributes.set(name, String(value)) },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null },
  }
}

function registryWith(service) {
  const services = service === undefined ? {} : { Loading: service }
  return () => ({ service: (name) => services[name] })
}

test('v-loading 调当前皮肤的 Loading.show，卸载时调用它返回的清理函数', () => {
  const shown = []
  let disposed = 0
  const loading = { show: (target, options) => { shown.push({ target, options }); return () => { disposed += 1 } } }
  const directive = createLoadingDirective(registryWith(loading))
  const el = makeElement()
  const binding = { value: { text: '加载中', background: 'transparent' } }
  directive.mounted(el, binding)
  assert.equal(shown.length, 1)
  assert.equal(shown[0].options.text, '加载中')
  assert.equal(shown[0].options.background, 'transparent')
  // 值没变（同文同底色）时 updated 不重建
  directive.updated(el, binding)
  assert.equal(shown.length, 1)
  directive.unmounted(el)
  assert.equal(disposed, 1)
})

test('v-loading 关闭时隐藏遮罩；再次打开才重新 show', () => {
  let disposed = 0
  let count = 0
  const directive = createLoadingDirective(registryWith({ show: () => { count += 1; return () => { disposed += 1 } } }))
  const el = makeElement()
  directive.mounted(el, { value: true })
  directive.updated(el, { value: false })
  assert.equal(disposed, 1)
  directive.updated(el, { value: true })
  assert.equal(count, 2)
  directive.unmounted(el)
  assert.equal(disposed, 2)
})

test('没有皮肤服务或未装 UiSkinPlugin 时 v-loading 静默、不抛错', () => {
  const directive = createLoadingDirective(registryWith(undefined))
  const el = makeElement()
  directive.mounted(el, { value: true })
  directive.updated(el, { value: false })
  directive.unmounted(el)
  const noRegistry = createLoadingDirective(() => undefined)
  noRegistry.mounted(el, { value: true })
  noRegistry.unmounted(el)
})

test('文案/底色：显式入参优先，其次 element-loading-* 静态属性', () => {
  assert.deepEqual(normalizeLoadingOptions('正在加载'), { text: '正在加载', background: '' })
  assert.deepEqual(
    normalizeLoadingOptions(true, { getAttribute: (name) => (name === 'element-loading-text' ? '属性文案' : name === 'element-loading-background' ? 'transparent' : null) }),
    { text: '属性文案', background: 'transparent' }
  )
  assert.deepEqual(
    normalizeLoadingOptions({ text: '显式', background: '#000' }, { getAttribute: () => '属性值' }),
    { text: '显式', background: '#000' }
  )
})
