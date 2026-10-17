import assert from 'node:assert/strict'
import test from 'node:test'
import { pageApiBindings, pageAssetFromScene, sceneFromPageAsset, validatePageAsset } from './page-asset.mjs'
import { clearKernel, registerPlugin } from './registry.mjs'

const widget = (key, name, purpose) => ({
  kind: 'widget',
  key,
  revision: 'r1',
  payload: purpose ? { name, sourcePurpose: purpose } : { name }
})
// 来源随接口资产声明：控件不再持有业务来源表。
const api = (key, sources) => ({
  kind: 'api',
  key,
  revision: 'r1',
  payload: { transport: 'host-proxy', ...(sources ? { sources } : {}) }
})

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

test('接口绑定来自接口资产声明的来源', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    widget('page-category-tree', '分类树', 'tree'),
    widget('page-asset-table', '资产表格', 'list'),
    api('/iot/product-category', [{ key: 'product', label: '产品', purpose: 'tree' }]),
    api('/iot/product', [{ key: 'product', label: '产品', purpose: 'list' }])
  ]))
  const page = pageAssetFromScene(
    {
      nodes: [
        { id: 'tree', symbol: 'page-category-tree', config: { source: 'product' } },
        { id: 'table', symbol: 'page-asset-table', config: { source: 'product', columns: [] } }
      ]
    },
    { key: 'product.page', title: '产品管理', route: 'iot/product' }
  )

  const { bindings, errors } = pageApiBindings(page)

  assert.deepEqual(errors, [])
  // 同一来源名按用途解析到不同接口：分类树取分类接口，列表取列表接口。
  assert.deepEqual(bindings.map((binding) => `${binding.source}(${binding.purpose})→${binding.api}`), [
    'product(tree)→/iot/product-category',
    'product(list)→/iot/product'
  ])
  assert.deepEqual(validatePageAsset(page), [])
})

test('同一来源被两条接口声明时取先装载者，不静默混用', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    widget('page-asset-table', '资产表格', 'list'),
    api('/iot/product', [{ key: 'product', label: '产品', purpose: 'list' }]),
    api('/iot/product-category', [{ key: 'product', label: '产品', purpose: 'list' }])
  ]))

  const page = pageAssetFromScene(
    { nodes: [{ id: 'table', symbol: 'page-asset-table', config: { source: 'product' } }] },
    { key: 'product.page', title: '产品管理', route: 'iot/product' }
  )

  // 先装载者生效（清单内顺序稳定）；冲突由 apiSourceIndex 的 duplicates 暴露给诊断。
  assert.deepEqual(pageApiBindings(page).bindings.map((binding) => binding.api), ['/iot/product'])
})

test('引用未装载控件仍被拒绝，缺少来源声明时由宿主驱动取数', () => {
  clearKernel()
  registerPlugin(plugin('equipment', [
    widget('page-asset-table', '资产表格', 'list'),
    api('/iot/product-category', [{ key: 'product', label: '产品', purpose: 'tree' }])
  ]))
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const errors = validatePageAsset(page)

  // tree 节点引用了未装载控件；table 节点的来源 product 在 list 用途下没有接口声明。
  // 两条都必须报出：控件缺失与接口缺失都不能静默放过。
  assert.deepEqual(errors, [
    '页面 product.page 的节点 tree 引用了未装载控件：page-category-tree',
    '页面 product.page 的节点 table 需要来源 product（list）的接口，但没有插件声明该接口资产'
  ])
})

test('未声明来源的控件由宿主驱动取数，不要求接口资产', () => {
  clearKernel()
  registerPlugin(plugin('page-designer', [widget('page-query-bar', '查询条件条')]))
  const page = pageAssetFromScene(
    { nodes: [{ id: 'query', symbol: 'page-query-bar', config: { source: 'product' } }] },
    { key: 'product.page', title: '产品管理', route: 'iot/product' }
  )

  assert.deepEqual(pageApiBindings(page).bindings, [])
  assert.deepEqual(validatePageAsset(page), [])
})

test('插件自带来源无需改内核即可绑定接口', () => {
  clearKernel()
  registerPlugin(plugin('pump', [
    widget('page-asset-table', '资产表格', 'list'),
    api('/iot/pump', [{ key: 'pump', label: '水泵', purpose: 'list' }])
  ]))

  const page = pageAssetFromScene(
    { nodes: [{ id: 'table', symbol: 'page-asset-table', config: { source: 'pump' } }] },
    { key: 'pump.page', title: '水泵', route: 'iot/pump' }
  )

  const { bindings } = pageApiBindings(page)

  assert.deepEqual(bindings.map((binding) => binding.api), ['/iot/pump'])
  assert.deepEqual(validatePageAsset(page), [])
})

test('控件未装载时页面校验报错', () => {
  clearKernel()
  const page = pageAssetFromScene(scene(), { key: 'product.page', title: '产品管理', route: 'iot/product' })

  const errors = validatePageAsset(page)

  assert.equal(errors.length, 2)
  assert.ok(errors.every((error) => error.includes('引用了未装载控件')))
})
