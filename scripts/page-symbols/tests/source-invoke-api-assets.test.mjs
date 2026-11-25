import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSourceInvokeApiAssets } from '../source-invoke-api-assets.mjs'

test('多文件图元的直接调用保留源码位置并只认 bundle 里真实存在的接口', () => {
  const bundle = {
    assets: [
      { kind: 'API', code: 'runtime_crud_page', content: { method: 'GET', url: '/runtime-crud/{{resource}}/page' } },
      {
        kind: 'SYMBOL',
        code: 'custom_runtime_crud_source',
        content: { html: { sourcePackage: { files: [
          { path: 'request.mjs', content: 'invokeApi' },
          { path: 'controller.mjs', content: 'invokeApi' },
        ] } } },
      },
    ],
  }
  const extractInvokeCalls = (_ts, _source, file) => file === 'request.mjs'
    ? [{ offset: 5, call: "invokeApi('runtime_crud_page')", method: 'INVOKE', assetCode: 'runtime_crud_page', status: 'direct-invoke-code', blockers: [] }]
    : [{ offset: 12, call: 'invokeApi(code, variables)', method: 'INVOKE', assetCode: null, status: 'dynamic-invoke-code', blockers: ['dynamic-invoke-code:controller.mjs:12'] }]
  const report = buildSourceInvokeApiAssets({ bundle, extractInvokeCalls, ts: {} })
  assert.equal(report.mappings.length, 2)
  assert.equal(report.mappings[0].assetCode, 'runtime_crud_page')
  assert.equal(report.mappings[0].consumerEntries[0], 'custom_runtime_crud_source')
  assert.match(report.mappings[0].source.path, /^custom_runtime_crud_source\/request\.mjs$/)
  assert.equal(report.mappings[1].assetCode, null)
  assert.deepEqual(report.mappings[1].blockers, ['dynamic-invoke-code:controller.mjs:12'])
})
