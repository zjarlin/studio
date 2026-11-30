import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createApiAssetMapper } from '../host-api-assets.mjs'
import { hostRootFrom, requireFrom } from '../../lib/packages.mjs'

// 映射器只依赖 TypeScript 编译器与接口内容校验；两者都从宿主 ui/ 取同一份，避免两套规则。
const repositoryRoot = hostRootFrom(import.meta.url)
const require = requireFrom(repositoryRoot)
const ts = require('typescript')
const { validateApiContent } = await import(
  pathToFileURL(path.join(repositoryRoot, 'studio/packages/common/components/online-openapi/frontend/api-content.mjs'))
)

const apiSource = [
  "export const base = '/system/user'",
  "export const getProfile = () => request.get({ url: '/system/user/profile/get' })"
].join('\n')

function mapper() {
  return createApiAssetMapper({
    ts,
    validateApiContent,
    readSource: (file) => {
      if (file !== 'src/api.ts') throw new Error(`测试没有登记这个源码：${file}`)
      return { content: apiSource }
    }
  })
}

function call(text, method = 'GET') {
  return { method, source: { path: 'src/api.ts', offset: 0, call: text } }
}

test('host transport 下 mode:api 可以发布成接口资产', () => {
  const result = mapper().mapCall(call("request.get({ url: '/system/user/profile/get', params: { id: 1 }, mode: 'api' })"))
  assert.deepEqual(result.blockers, [])
  assert.equal(result.publishable, true)
  assert.equal(result.status, 'schema-validated-awaiting-host-execution')
  assert.match(result.assetCode, /^page_api_[0-9a-f]{20}$/)
  // mode 不参与资产签名，也不会出现在替换代码里。
  assert.equal(result.replacement.includes('mode'), false)
  assert.ok(result.replacement.startsWith('globalThis.scada.invokeApi('))
})

test('host transport 下 mode:demo 必须阻塞，不能被提升成真实请求', () => {
  const result = mapper().mapCall(call("request.get({ url: '/system/user/profile/get', mode: 'demo' })"))
  assert.equal(result.publishable, undefined)
  assert.equal(result.assetCode, null)
  assert.equal(result.replacement, null)
  assert.deepEqual(result.blockers, ['request-option-requires-adapter:mode'])
})

test('对象属性书写顺序不影响资产签名，同一接口永远得到同一个 code', () => {
  const first = mapper().mapCall(call("request.put({ url: '/system/user/profile/update-password', data: value })", 'PUT'))
  const second = mapper().mapCall(call("request.put({ data: value, url: '/system/user/profile/update-password' })", 'PUT'))
  const third = mapper().mapCall(call("request.put({ data: value, mode: 'api', url: '/system/user/profile/update-password' })", 'PUT'))
  assert.deepEqual(first.blockers, [])
  assert.equal(first.assetCode, second.assetCode)
  assert.equal(first.assetCode, third.assetCode)
  assert.equal(first.replacement, second.replacement)
  // 钉住线上接口库已有的 code：签名规则一改，这条立刻红。
  assert.equal(first.assetCode, 'page_api_27a2a0246513954b8ac6')
})

test('同一接口在不同映射器实例中签名一致，跨批编译不会漂移', () => {
  const code = 'page_api_7d99c3fec2169696c7e3'
  for (let round = 0; round < 3; round += 1) {
    const result = mapper().mapCall(call("request.get({ url: '/system/user/profile/get' })"))
    assert.deepEqual(result.blockers, [])
    assert.equal(result.assetCode, code)
  }
})

test('重复映射同一接口只登记一份资产', () => {
  const instance = mapper()
  instance.mapCall(call("request.get({ url: '/system/user/profile/get' })"))
  instance.mapCall(call("request.get({ url: '/system/user/profile/get', params: {} })"))
  instance.mapCall(call("request.get({ url: '/system/user/profile/get' })"))
  assert.equal(instance.assets.size, 2)
})
