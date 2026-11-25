import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchDataBindings, normalizeDataSource, resourceFields } from '../frontend/project-assets/data-binding.mjs'
import { validateBinding } from '../frontend/graphics/scene.mjs'
import { drawingReadings } from '../frontend/graphics/runtime.mjs'

const source = { kind: 'resource', code: 'orders', mode: 'field', field: 'amount', recordId: '42' }
const settings = { source, unit: '', decimals: 0, maxAgeMillis: 30000, runningValue: '1', alarmValue: '', openOnClick: true }
const metadata = { permissions: { read: true }, option: { rowKey: 'key', column: [{ prop: 'amount', label: '金额' }] } }

test('绑定往返保留数据源与弹窗开关，拒绝混合来源和任意地址', () => {
  assert.deepEqual(validateBinding(JSON.parse(JSON.stringify(settings))), settings)
  for (const bad of [{ ...settings, deviceId: 'x' }, { ...settings, openOnClick: 'true' }, { ...settings, source: { ...source, url: 'https://example.com' } }]) {
    assert.throws(() => validateBinding(bad))
  }
  assert.throws(() => normalizeDataSource({ ...source, field: '__proto__' }))
  assert.throws(() => normalizeDataSource({ kind: 'history', deviceId: '7', key: 'current', windowMillis: 2678400001, limit: 100 }))
})

test('业务字段按元数据主键精确查询，同一请求去重，零值可进入运行态', async () => {
  const calls = []
  const ports = {
    async resourceMetadata(code) {
      calls.push({ kind: 'metadata', code })
      return metadata
    },
    async resourcePage(code, params) {
      calls.push({ kind: 'page', code, params })
      return { list: [{ key: '42', amount: 0 }], total: 1 }
    },
    async deviceHistoryPage() {
      throw new Error('本用例只用资源绑定')
    }
  }
  const values = await fetchDataBindings({ a: source, b: source }, ports, 1000)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].params, { pageNo: 1, pageSize: 1, key: '42' })
  const reading = drawingReadings({ nodes: [{ id: 'a', binding: settings }], shapes: [] }, {}, 1100, [], values).a
  assert.equal(reading.status, 'good')
  assert.equal(reading.value, 0)
  assert.equal(drawingReadings({ nodes: [{ id: 'a', binding: settings }] }, {}, 32000, [], values).a.status, 'stale')
})

test('列表和总数独立取值，记录消失、权限撤销和接口失败不冒充成功', async () => {
  const list = [{ key: '42', amount: false }]
  const ports = (pageValue) => ({
    async resourceMetadata() { return metadata },
    async resourcePage() { return pageValue },
    async deviceHistoryPage() { throw new Error('本用例只用资源绑定') }
  })
  const result = await fetchDataBindings(
    { rows: { ...source, mode: 'rows' }, count: { ...source, mode: 'count' }, field: source },
    ports({ list, total: 250 })
  )
  assert.deepEqual(result.rows.value, list)
  assert.equal(result.count.value, 250)
  assert.equal(result.field.value, false)
  const missing = await fetchDataBindings({ a: source }, ports({ list: [], total: 0 }))
  assert.equal(missing.a.value, undefined)
  const denied = await fetchDataBindings({ a: source }, {
    async resourceMetadata() { return { ...metadata, permissions: { read: false } } },
    async resourcePage() { throw new Error('无读权限时不应再请求列表') },
    async deviceHistoryPage() { throw new Error('本用例只用资源绑定') }
  })
  assert.equal(denied.a.error, 'dataBindingDenied')
  const failed = await fetchDataBindings({ a: source }, {
    async resourceMetadata() { throw new Error('503') },
    async resourcePage() { throw new Error('元数据失败时不应请求列表') },
    async deviceHistoryPage() { throw new Error('本用例只用资源绑定') }
  })
  assert.equal(failed.a.error, '503')
  assert.equal(failed.a.value, undefined)
})

test('历史按属性查询、按时间排序，保留坏质量，不把坏值画成零', async () => {
  const history = { kind: 'history', deviceId: '7', key: 'motor.current', windowMillis: 3600000, limit: 100 }
  let query
  const values = await fetchDataBindings({ a: history }, {
    async resourceMetadata() { throw new Error('历史绑定不应请求资源元数据') },
    async resourcePage() { throw new Error('历史绑定不应请求资源列表') },
    async deviceHistoryPage(params) {
      query = params
      return { total: 3, list: [
        { sampledAt: '2026-01-01T00:03:00Z', sample: { value: 99, quality: 'bad' } },
        { sampledAt: '2026-01-01T00:02:00Z', sample: { value: 12, quality: 'good' } },
        { sampledAt: '2026-01-01T00:01:00Z', sample: { value: 0, quality: 'good' } }
      ] }
    }
  }, Date.parse('2026-01-01T01:00:00Z'))
  assert.equal(query.propertyKey, 'motor.current')
  assert.equal(query.from, '2026-01-01T00:00:00.000Z')
  assert.deepEqual(values.a.value.map((item) => item.y), [0, 12, undefined])
  assert.equal(values.a.variables.rows[2].value, 99)
  assert.equal(values.a.variables.rows[2].quality, 'bad')
})

test('字段选择沿用中文元数据且排除危险属性', () => {
  assert.deepEqual(resourceFields({ option: { column: [{ prop: '__proto__' }], group: [{ column: [{ prop: 'name', label: '名称' }] }] } }), [{ key: 'name', label: '名称' }])
})
