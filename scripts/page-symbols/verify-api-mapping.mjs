import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const { hostApiRequest } = await import(pathToFileURL(path.join(root, 'studio/packages/common/components/online-openapi/frontend/host-api.mjs')))
const report = JSON.parse(fs.readFileSync(path.join(output, 'host-api-assets.json'), 'utf8'))
const encoded = report.mappings.find((mapping) => mapping.assetCode && mapping.source.call.includes('encodeURIComponent(entry.modelId)') && mapping.variables.url0 === 'entry.modelId')
assert(encoded, '应包含原有encodeURIComponent(entry.modelId)业务调用')
const asset = report.assets.find((asset) => asset.code === encoded.assetCode)
const id = '设备 A'
const variables = { url0: id, params: { tags: ['a', 'b'], active: true, page: 2 } }
const request = hostApiRequest(asset.content, variables)
assert(request.url.includes(encodeURIComponent(id)), '中文与空格必须编码一次')
assert(!request.url.includes('%25'), '不得再次编码百分号')
if (asset.content.params) { assert.deepEqual(request.params, variables.params) }
assert.throws(() => hostApiRequest(asset.content, { ...variables, url0: encodeURIComponent(id) }), /转义|穿越/, '双重编码负样本必须拒绝')
const dataMapping = report.mappings.find((mapping) => mapping.assetCode && mapping.variables.data)
const dataAsset = report.assets.find((asset) => asset.code === dataMapping.assetCode)
const data = { name: '设备 A', enabled: true, children: [1, 2], extra: null }
assert.deepEqual(hostApiRequest(dataAsset.content, { data }).data, data, '请求体不能丢失JSON类型或结构')
assert.throws(() => hostApiRequest(dataAsset.content, {}), /变量缺失/)
const updateReadAsset = report.assets.find((candidate) => candidate.name === 'PUT /system/notify-message/update-read')
assert(updateReadAsset, '应包含站内信批量已读接口资产')
const selectedIds = [1, 2]
const updateReadRequest = hostApiRequest(updateReadAsset.content, { params: { ids: selectedIds } })
assert.deepEqual(updateReadRequest.params, { ids: selectedIds }, '批量已读参数必须保留数组而不是预拼接字符串')
const serializeRepeatedParams = (params) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(key, String(item))
    }
  }
  return search.toString()
}
const repeatedQuery = serializeRepeatedParams(updateReadRequest.params)
assert.equal(repeatedQuery, 'ids=1&ids=2', '数组参数必须序列化为顺序稳定的重复键')
const preStringifiedQuery = serializeRepeatedParams({ ids: '1,2' })
assert.equal(preStringifiedQuery, 'ids=1%2C2', '预拼接字符串负样本应产生编码后的逗号')
assert.notEqual(preStringifiedQuery, repeatedQuery, '预拼接字符串不能通过重复键断言')
fs.writeFileSync(path.join(output, 'api-mapping-checks.json'), JSON.stringify({ encodedSource: encoded.source, encodedVariables: encoded.variables, url: request.url, updateRead: { assetCode: updateReadAsset.code, params: updateReadRequest.params, query: repeatedQuery, preStringifiedNegative: preStringifiedQuery }, checks: ['unicode-space-encoded-once', 'double-encoding-negative-rejected', 'json-data-shape-preserved', 'missing-variable-negative-rejected', 'repeated-query-array-preserved', 'repeated-query-serialization-exact', 'pre-stringified-query-negative-different'] }, null, 2))
console.log('PASS host API mappings: Unicode/space once, JSON shape, repeated query array, negative double encoding/pre-stringification/missing variable')
