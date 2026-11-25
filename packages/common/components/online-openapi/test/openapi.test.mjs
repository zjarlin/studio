import test from 'node:test'
import assert from 'node:assert/strict'
import {
  OpenApiError,
  openApiBaseUrl,
  openApiContent,
  openApiOperations,
  parseOpenApiDocument
} from '../frontend/openapi.mjs'

const DOC = {
  openapi: '3.0.3',
  servers: [{ url: 'https://api.example.com/v1/' }],
  paths: {
    '/trend': {
      get: {
        operationId: 'getTrend',
        summary: '趋势',
        description: '按位号取趋势',
        parameters: [
          { name: 'deviceId', in: 'query', required: true },
          { name: 'optional', in: 'query' },
          { name: 'X-Tenant', in: 'header', example: 't1' }
        ]
      }
    },
    '/devices/{id}/report': {
      parameters: [{ name: 'id', in: 'path', required: true }],
      post: {
        operationId: 'postReport',
        summary: '上报',
        requestBody: {
          content: {
            'application/json': {
              example: { value: 3, active: true }
            }
          }
        }
      }
    },
    '/noop': {}
  }
}

test('OpenAPI JSON → 接口草稿：方法、URL、查询占位与请求体', () => {
  const operations = openApiOperations(DOC)
  assert.equal(operations.length, 2)
  const trend = operations.find((item) => item.code === 'getTrend')
  assert.equal(trend.method, 'GET')
  assert.equal(trend.url, 'https://api.example.com/v1/trend?deviceId={{deviceId}}')
  assert.equal(trend.name, '趋势')
  assert.deepEqual(trend.headers, { 'X-Tenant': 't1' })
  assert.equal(trend.body, undefined)

  const report = operations.find((item) => item.code === 'postReport')
  assert.equal(report.method, 'POST')
  // 路径参数与查询参数共用同一套 {{name}} 插值
  assert.equal(report.url, 'https://api.example.com/v1/devices/{{id}}/report')
  assert.deepEqual(JSON.parse(report.body), { value: 3, active: true })
})

test('定位资源的可选查询参数也做成占位符，采集数据接口导入后可直接运行', () => {
  const doc = {
    openapi: '3.1.1',
    paths: {
      '/iot/device/assembly/latest': {
        get: {
          operationId: 'getDeviceLatest',
          parameters: [
            { name: 'id', in: 'query', schema: { type: 'string' } },
            { name: 'pageNo', in: 'query', schema: { type: 'integer' } },
            { name: 'keyword', in: 'query', schema: { type: 'string' } }
          ]
        }
      },
      '/iot/device/assembly/history': {
        get: {
          operationId: 'getDeviceHistory',
          parameters: [
            { name: 'id', in: 'query' },
            { name: 'propertyId', in: 'query' },
            { name: 'from', in: 'query' },
            { name: 'limit', in: 'query' }
          ]
        }
      }
    }
  }
  const operations = openApiOperations(doc)
  assert.equal(
    operations.find((item) => item.code === 'getDeviceLatest').url,
    '/iot/device/assembly/latest?id={{id}}'
  )
  // 时间范围、分页这类过滤器留在调用方，不强迫每个接口都填一堆值。
  assert.equal(
    operations.find((item) => item.code === 'getDeviceHistory').url,
    '/iot/device/assembly/history?id={{id}}&propertyId={{propertyId}}'
  )
})

test('服务地址可覆盖；Swagger 2 用 host + basePath 拼基地址', () => {
  assert.equal(openApiBaseUrl(DOC), 'https://api.example.com/v1')
  assert.equal(openApiBaseUrl(DOC, 'https://other.test/'), 'https://other.test')
  const swagger = {
    swagger: '2.0',
    host: 'a.com',
    basePath: '/v1',
    schemes: ['http'],
    paths: { '/x': { get: { operationId: 'getX' } } }
  }
  assert.equal(openApiOperations(swagger)[0].url, 'http://a.com/v1/x')
})

test('标识去重：同批次重名自动加序号，不覆盖已有资产', () => {
  const doc = {
    openapi: '3.0.0',
    paths: {
      '/a': { get: { operationId: 'getValue' } },
      '/b': { get: { operationId: 'getValue' } },
      '/c': { get: { operationId: 'getValue' } }
    }
  }
  const codes = openApiOperations(doc).map((item) => item.code)
  assert.deepEqual(codes, ['getValue', 'getValue_2', 'getValue_3'])
})

test('YAML 与坏文档给出可执行提示，而不是静默解析错', () => {
  assert.throws(() => parseOpenApiDocument('openapi: 3.0.0\npaths: {}'), /导出为 JSON/)
  assert.throws(() => parseOpenApiDocument('{'), /解析失败/)
  assert.throws(() => parseOpenApiDocument('{"paths":{}}'), /版本字段/)
  assert.throws(() => parseOpenApiDocument('{"openapi":"3.0.0"}'), /缺少 paths/)
  assert.throws(() => openApiOperations(parseOpenApiDocument('{"openapi":"3.0.0","paths":{}}')), OpenApiError)
  assert.throws(
    () => openApiOperations(parseOpenApiDocument('{"openapi":"3.0.0","paths":{"/x":{"trace":{}}}}')),
    /没有可导入的接口/
  )
})

test('草稿 → 资产 content 只保留协议字段', () => {
  const content = openApiContent({
    method: 'POST',
    url: 'https://a.com/x',
    headers: { 'X-T': '1' },
    body: '{"a":1}',
    description: '说明',
    code: 'ignored'
  })
  assert.deepEqual(content, {
    method: 'POST',
    url: 'https://a.com/x',
    headers: { 'X-T': '1' },
    body: '{"a":1}',
    description: '说明'
  })
})
