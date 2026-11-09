import assert from 'node:assert/strict'
import test from 'node:test'
import { clearKernel, registerPlugin } from './registry.mjs'
import { apiSourceIndex, declaredSourceOptions, normalizeSourceDeclaration, resolveSourceApi } from './api-sources.mjs'

const plugin = (id, assets) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets
})

test('来源声明支持字符串与对象两种写法，并带用途', () => {
  assert.deepEqual(normalizeSourceDeclaration('pump'), { key: 'pump', label: 'pump', purpose: 'list' })
  assert.deepEqual(normalizeSourceDeclaration({ key: 'pump', label: '水泵' }), {
    key: 'pump',
    label: '水泵',
    purpose: 'list'
  })
  // 标签缺省回落来源名；空 key 一律忽略；未识别用途按 list 处理。
  assert.deepEqual(normalizeSourceDeclaration({ key: 'pump', label: '  ' }), {
    key: 'pump',
    label: 'pump',
    purpose: 'list'
  })
  assert.deepEqual(normalizeSourceDeclaration({ key: 'pump', purpose: 'tree' }), {
    key: 'pump',
    label: 'pump',
    purpose: 'tree'
  })
  assert.equal(normalizeSourceDeclaration({ key: 'pump', purpose: 'nope' }).purpose, 'list')
  assert.equal(normalizeSourceDeclaration(''), undefined)
  assert.equal(normalizeSourceDeclaration({ label: 'x' }), undefined)
  assert.equal(normalizeSourceDeclaration(undefined), undefined)
})

test('插件自带的接口资产即可解析来源，无需壳内硬编码', () => {
  clearKernel()
  registerPlugin(
    plugin('pump', [
      {
        kind: 'api',
        key: '/example/pump',
        revision: 'r1',
        payload: { transport: 'host-proxy', sources: ['pump', { key: 'pump-pressure', label: '水泵压力' }] }
      }
    ])
  )

  assert.equal(resolveSourceApi('pump'), '/example/pump')
  assert.equal(resolveSourceApi('pump-pressure'), '/example/pump')
  assert.equal(resolveSourceApi('pump', 'tree'), '', '未声明用途时不跨用途兜底')
  assert.equal(resolveSourceApi('unknown'), '')
  assert.equal(resolveSourceApi(''), '')
})

test('未声明 sources 的接口资产不建立来源索引', () => {
  clearKernel()
  registerPlugin(plugin('a', [{ kind: 'api', key: '/example/a', revision: 'r1', payload: { transport: 'host-proxy' } }]))

  assert.deepEqual(declaredSourceOptions(), [])
  assert.equal(resolveSourceApi('a'), '')
})

test('设计器可选来源来自资产声明，按来源标识排序', () => {
  clearKernel()
  registerPlugin(
    plugin('b', [{ kind: 'api', key: '/example/b', revision: 'r1', payload: { sources: [{ key: 'zeta', label: 'Z' }] } }])
  )
  registerPlugin(
    plugin('a', [{ kind: 'api', key: '/example/a', revision: 'r1', payload: { sources: [{ key: 'alpha', label: 'A' }] } }])
  )

  assert.deepEqual(
    declaredSourceOptions().map((item) => [item.key, item.label, item.api]),
    [
      ['alpha', 'A', '/example/a'],
      ['zeta', 'Z', '/example/b']
    ]
  )
})

test('停用插件的来源不进入索引', () => {
  clearKernel()
  registerPlugin({
    ...plugin('a', [{ kind: 'api', key: '/example/a', revision: 'r1', payload: { sources: ['a'] } }]),
    enabled: false
  })

  assert.equal(resolveSourceApi('a'), '')
  assert.deepEqual(declaredSourceOptions(), [])
})

test('同一（来源，用途）被两个接口声明时保留先装载者并报出冲突', () => {
  clearKernel()
  registerPlugin(plugin('a', [{ kind: 'api', key: '/example/a', revision: 'r1', payload: { sources: ['shared'] } }]))
  registerPlugin(plugin('b', [{ kind: 'api', key: '/example/b', revision: 'r1', payload: { sources: ['shared'] } }]))

  const index = apiSourceIndex()

  assert.equal(index.byKey.get('shared|list').api, '/example/a')
  assert.equal(index.duplicates.length, 1, '冲突必须被报出，不能静默取其一')
  assert.match(index.duplicates[0], /shared/)
})

test('同一来源的不同用途指向不同接口且不视为冲突', () => {
  // 分类树与列表共用来源名：用途参与定位，两者共存不冲突。
  clearKernel()
  registerPlugin(
    plugin('equipment', [
      { kind: 'api', key: '/example/category', revision: 'r1', payload: { sources: [{ key: 'product', label: '产品', purpose: 'tree' }] } },
      { kind: 'api', key: '/example/resource', revision: 'r1', payload: { sources: [{ key: 'product', label: '产品', purpose: 'list' }] } }
    ])
  )

  assert.deepEqual(apiSourceIndex().duplicates, [])
  assert.equal(resolveSourceApi('product', 'list'), '/example/resource')
  assert.equal(resolveSourceApi('product', 'tree'), '/example/category')
  // 用途缺省按列表处理。
  assert.equal(resolveSourceApi('product'), '/example/resource')
  // 设计器只让用户选来源，同一来源的多个用途合并成一条。
  assert.deepEqual(
    declaredSourceOptions().map((item) => item.key),
    ['product']
  )
})
