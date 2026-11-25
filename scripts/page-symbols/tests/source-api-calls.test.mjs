import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractSourceApiCalls, extractSourceInvokeApiCalls } from '../source-api-calls.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const require = createRequire(path.join(root, 'ui/package.json'))
const ts = require('typescript')

test('从覆盖源码提取请求调用并保留真实偏移', () => {
  const source = `export const update = (ids: number[]) => request.put({\n  url: '/system/notify-message/update-read',\n  params: { ids }\n})\nconst ignored = client.search('x')\n`
  const calls = extractSourceApiCalls(ts, source)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'put')
  assert.equal(calls[0].receiver, 'request')
  assert.equal(calls[0].offset, source.indexOf('request.put'))
  assert.match(calls[0].call, /params: \{ ids \}/)
})

test('识别请求门面的全部受支持方法并按偏移排序', () => {
  const source = `httpClient.get({ url: '/a' })\nthis.axios.post({ url: '/b' })\nrequest.download({ url: '/c' })\nservice.get('/ignored')\n`
  const calls = extractSourceApiCalls(ts, source)
  assert.deepEqual(calls.map(({ method }) => method), ['get', 'post', 'download'])
  assert.deepEqual(calls.map(({ offset }) => offset), [...calls.map(({ offset }) => offset)].sort((left, right) => left - right))
})

test('提取源码图元的直接接口库调用，静态 code 与动态 code 分开', () => {
  const source = `const page = await globalThis.scada.invokeApi('runtime_crud_page', { resource, params })\nconst metadata = await window.scada.invokeApi(\`runtime_crud_metadata\`, { resource })\nawait globalThis.scada.uploadApi('page_api_upload', form)\nawait globalThis.scada.invokeApi(code, variables)\nawait unrelated.invokeApi('ignored', {})\n`
  const calls = extractSourceInvokeApiCalls(ts, source)
  assert.deepEqual(calls.map(({ assetCode }) => assetCode), ['runtime_crud_page', 'runtime_crud_metadata', 'page_api_upload', null])
  assert.deepEqual(calls.map(({ method }) => method), ['INVOKE', 'INVOKE', 'UPLOAD', 'INVOKE'])
  assert.equal(calls.at(-1).status, 'dynamic-invoke-code')
  assert.equal(calls.at(-1).blockers.length, 1)
})
