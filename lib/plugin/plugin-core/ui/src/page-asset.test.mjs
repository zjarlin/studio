import assert from 'node:assert/strict'
import test from 'node:test'
import { pageApiBindings, pageAssetFromScene, sceneFromPageAsset, validatePageAsset } from './page-asset.mjs'
import { clearKernel, registerPlugin } from './registry.mjs'

const widget = (key, name, apiBySource) => ({
  kind: 'widget',
  key,
  revision: 'r1',
  payload: apiBySource ? { name, apiBySource } : { name }
})
const api = (key) => ({ kind: 'api', key, revision: 'r1', payload: { transport: 'host-proxy' } })

const plugin = (id, assets) => ({ id, name: `插件 ${id}`, version: '1.0.0', revision: 'r1', assets })

const scene = () => ({
  nodes: [
    { id: 'tree', symbol: 'page-category-tree', x: 20, y: 40, label: '分类', config: { source: 'product' } },
    { id: 'table', symbol: 'page-asset-table', x: 20, y: 260, scale: 1.5, config: { source: 'product', columns: [] } }
  ]
})

test('画布文档转成页面资产并保留位置与配置', () => {
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product', order: 1 })

  assert.equal(page.kind, 'page')
  assert.equal(page.key, 'product.page')
  assert.equal(page.payload.title, '产品管理')
  assert.equal(page.payload.nodes.length, 2)
  assert.equal(page.payload.nodes[0].widget, 'page-category-tree')
  assert.deepEqual(page.payload.nodes[1].position, { x: 20, y: 260, scale: 1.5, rotation: 0 })
  assert.ok(page.revision.startsWith('r'))
})

test('页面资产还原成画布文档保持结构', () => {
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const restored = sceneFromPageAsset(page)

  assert.deepEqual(restored.nodes.map((node) => node.id), ['tree', 'table'])
  assert.equal(restored.nodes[1].symbol, 'page-asset-table')
  assert.equal(restored.nodes[1].scale, 1.5)
  assert.equal(restored.nodes[1].config.source, 'product')
})

test('缺少控件或标识时报中文错误', () => {
  assert.throws(
    () => pageAssetFromScene({ nodes: [{ symbol: 'page-asset-table' }] }, { key: 'p', title: 'P', route: 'p' }),
    /页面资产转换失败：页面 p 存在缺少标识的节点/
  )
  assert.throws(
    () => pageAssetFromScene({ nodes: [] }, { key: 'p', route: 'p' }),
    /页面资产转换失败：页面 p 缺少标题/
  )
})

test('接口绑定来自控件声明的来源映射', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    widget('page-category-tree', '分类树', { product: '/iot/product-category/**' }),
    widget('page-asset-table', '资产表格', { product: '/iot/product/**' }),
    api('/iot/product/**'),
    api('/iot/product-category/**')
  ]))
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const { bindings, errors } = pageApiBindings(page)

  assert.deepEqual(errors, [])
  assert.deepEqual(bindings.map((binding) => binding.api), ['/iot/product-category/**', '/iot/product/**'])
  assert.deepEqual(validatePageAsset(page), [])
})

test('未声明的接口资产与未知来源都被拒绝', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    widget('page-category-tree', '分类树', { product: '/iot/product-category/**' }),
    widget('page-asset-table', '资产表格', { product: '/iot/product/**' }),
    api('/iot/product-category/**')
  ]))
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const errors = validatePageAsset(page)

  assert.deepEqual(errors, [
    '页面 product.page 的节点 table 需要接口 /iot/product/**，但没有插件声明该 API 资产'
  ])
})

test('未声明来源映射的控件由宿主驱动取数，不要求接口资产', () => {
  clearKernel()
  registerPlugin(plugin('page-designer', [widget('page-query-bar', '查询条件条')]))
  const page = pageAssetFromScene(
    { nodes: [{ id: 'query', symbol: 'page-query-bar', config: { source: 'product' } }] },
    { key: 'product.page', title: '产品管理', route: 'iot/product' }
  )

  assert.deepEqual(pageApiBindings(page).bindings, [])
  assert.deepEqual(validatePageAsset(page), [])
})

test('声明了来源映射但不支持该来源时报错', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [widget('page-asset-table', '资产表格', { product: '/iot/product/**' })]))

  const page = pageAssetFromScene(
    { nodes: [{ id: 'table', symbol: 'page-asset-table', config: { source: 'device' } }] },
    { key: 'product.page', title: '产品管理', route: 'iot/product' }
  )

  assert.deepEqual(validatePageAsset(page), [
    '控件 page-asset-table 不支持来源 device，节点 table 无法绑定接口'
  ])
})

test('控件未装载时页面校验报错', () => {
  clearKernel()
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const errors = validatePageAsset(page)

  assert.equal(errors.length, 2)
  assert.ok(errors.every((error) => error.includes('引用了未装载控件')))
})
