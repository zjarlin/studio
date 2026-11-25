import assert from 'node:assert/strict'
import test from 'node:test'
import { buildApiClosure, requestMatches, urlTemplateToRegExp } from '../api-closure.mjs'

test('URL 模板按整段匹配，占位符只吃一段', () => {
  assert.equal(urlTemplateToRegExp('/iot/alert-config/page').test('/iot/alert-config/page'), true)
  assert.equal(urlTemplateToRegExp('/iot/alert-config/page').test('/iot/alert-config/page/1'), false)
  const templated = urlTemplateToRegExp('/runtime-crud/{{resource}}/metadata')
  assert.equal(templated.test('/runtime-crud/user/metadata'), true)
  assert.equal(templated.test('/runtime-crud/user/metadata/extra'), false)
  // 正则元字符必须转义，否则 `/a.b` 会把 `/axb` 也算成同一个接口。
  assert.equal(urlTemplateToRegExp('/infra/file/a.b').test('/infra/file/axb'), false)
})

test('执行状态要求 method 与 path 同时命中', () => {
  assert.equal(requestMatches('GET', '/iot/alert-config/page', { method: 'GET', path: '/iot/alert-config/page?pageNo=1' }), true)
  assert.equal(requestMatches('POST', '/iot/alert-config/page', { method: 'GET', path: '/iot/alert-config/page' }), false)
  assert.equal(requestMatches('GET', '/iot/alert-config/page', { method: 'GET', url: '/iot/alert-config/page' }), true)
})

test('登记看 bundle 里真实存在的 code，执行只认浏览器证据里的请求', () => {
  const bundle = {
    assets: [
      { kind: 'API', code: 'page_api_a', content: { method: 'GET', url: '/iot/alert-config/page' } },
      { kind: 'API', code: 'page_api_b', content: { method: 'PUT', url: '/runtime-crud/{{resource}}/metadata' } },
      { kind: 'SYMBOL', code: 'custom_source_x', content: {} },
    ],
  }
  const hostApiAssets = {
    mappings: [
      {
        id: 'api-a', method: 'GET', assetCode: 'page_api_a', status: 'schema-validated-awaiting-host-execution',
        publishable: true, blockers: [], source: { path: 'studio/a.ts' },
        consumerEntries: ['studio/pages/a.vue'],
      },
      {
        id: 'api-b', method: 'PUT', assetCode: 'page_api_b', status: 'schema-validated-awaiting-host-execution',
        publishable: true, blockers: [], source: { path: 'studio/b.ts' },
        consumerEntries: ['studio/pages/b.vue'],
      },
      {
        id: 'api-c', method: 'POST', assetCode: undefined, status: 'requires-request-argument-and-response-adapter',
        publishable: false, blockers: ['request-option-requires-adapter:data'], source: { path: 'studio/c.ts' },
        consumerEntries: ['studio/pages/a.vue'],
      },
    ],
  }
  const proofs = [{ fixtureRequests: [{ method: 'GET', path: '/iot/alert-config/page?pageNo=1' }] }]
  const report = buildApiClosure({ bundle, hostApiAssetsList: [hostApiAssets], proofs })
  assert.deepEqual(report.totals, {
    calls: 3, registered: 2, executed: 1, unregistered: 1, bundleApis: 2, proofs: 1, recordedRequests: 1,
  })
  assert.deepEqual(report.unregisteredByBlocker, { 'request-option-requires-adapter:data': 1 })
  const bySource = Object.fromEntries(report.sources.map((row) => [row.source, row]))
  assert.deepEqual(bySource['studio/pages/a.vue'], { source: 'studio/pages/a.vue', calls: 2, registered: 1, executed: 1, blocked: 1 })
  assert.deepEqual(bySource['studio/pages/b.vue'], { source: 'studio/pages/b.vue', calls: 1, registered: 1, executed: 0, blocked: 0 })
  assert.equal(report.mappings.find((row) => row.id === 'api-b').executed, false)
})

test('没有任何证据时执行数为 0，不会把「已登记」当成「已验证」', () => {
  const report = buildApiClosure({
    bundle: { assets: [{ kind: 'API', code: 'page_api_a', content: { method: 'GET', url: '/x' } }] },
    hostApiAssetsList: [{ mappings: [{ id: 'api-a', method: 'GET', assetCode: 'page_api_a', status: 's', publishable: true, blockers: [], source: { path: 'studio/a.ts' } }] }],
    proofs: [],
  })
  assert.equal(report.totals.executed, 0)
  assert.equal(report.totals.registered, 1)
})

test('多份切片里同一条调用只计一次，后到的文件只补资产', () => {
  const bundle = { assets: [{ kind: 'API', code: 'page_api_a', content: { method: 'GET', url: '/x' } }] }
  const first = { mappings: [{ id: 'api-a', method: 'GET', status: 's', publishable: true, blockers: [], source: { path: 'studio/a.ts' } }] }
  const second = { mappings: [{ id: 'api-a', method: 'GET', assetCode: 'page_api_a', status: 's', publishable: true, blockers: [], source: { path: 'studio/a.ts' } }] }
  const report = buildApiClosure({ bundle, hostApiAssetsList: [first, second], proofs: [] })
  assert.equal(report.totals.calls, 1)
  // 同一条调用只算一次；后到的切片补上了 assetCode，就按映射得更远的那条口径算已登记。
  assert.equal(report.totals.registered, 1)
  assert.equal(report.mappings[0].code, 'page_api_a')
  // 反向：已登记的那条不会被后面没有 code 的旧切片冲掉。
  const reversed = buildApiClosure({ bundle, hostApiAssetsList: [second, first], proofs: [] })
  assert.equal(reversed.totals.registered, 1)
})

test('直接 invokeApi 调用按资产 code 回溯，动态 code 保持阻塞', () => {
  const bundle = {
    assets: [
      { kind: 'API', code: 'runtime_crud_page', content: { method: 'GET', url: '/runtime-crud/{{resource}}/page' } },
    ],
  }
  const report = buildApiClosure({
    bundle,
    hostApiAssetsList: [{
      mappings: [
        { id: 'direct', method: 'INVOKE', assetCode: 'runtime_crud_page', status: 'direct-invoke-code', publishable: true, blockers: [], source: { path: 'source-assets.mjs' }, consumerEntries: ['custom_runtime_crud_source'] },
        { id: 'dynamic', method: 'INVOKE', assetCode: null, status: 'dynamic-invoke-code', publishable: false, blockers: ['dynamic-invoke-code:request.mjs:1'], source: { path: 'request.mjs' }, consumerEntries: ['custom_runtime_crud_source'] },
      ],
    }],
    proofs: [{ requests: [{ code: 'runtime_crud_page', method: 'GET', path: '/runtime-crud/device/page' }] }],
  })
  assert.equal(report.mappings.find((row) => row.id === 'direct').registered, true)
  assert.equal(report.mappings.find((row) => row.id === 'direct').executed, true)
  assert.equal(report.mappings.find((row) => row.id === 'dynamic').registered, false)
  assert.deepEqual(report.unregisteredByBlocker, { 'dynamic-invoke-code:request.mjs:1': 1 })
})
