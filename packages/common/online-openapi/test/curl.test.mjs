import test from 'node:test'
import assert from 'node:assert/strict'
import { CurlError, curlDraft, parseCurl, tokenizeCurl } from '../frontend/curl.mjs'

test('裸 URL 默认 GET', () => {
  const result = parseCurl('curl https://api.example.com/v1/devices')
  assert.equal(result.method, 'GET')
  assert.equal(result.url, 'https://api.example.com/v1/devices')
  assert.equal(result.body, '')
  assert.deepEqual(result.headers, {})
})

test('-X + -H + -d：方法、头与 JSON 请求体', () => {
  const result = parseCurl(
    "curl -X POST 'https://api.example.com/hook' -H 'Content-Type: application/json' -d '{\"a\":1}'"
  )
  assert.equal(result.method, 'POST')
  assert.deepEqual(result.headers, { 'Content-Type': 'application/json' })
  assert.equal(result.body, '{"a":1}')
})

test('--json 覆盖 Content-Type 并拼接多段请求体', () => {
  const result = parseCurl(`curl --json '{"a":' --json '1}' https://api.example.com/j`)
  assert.equal(result.headers['Content-Type'], 'application/json')
  assert.equal(result.body, '{"a":1}')
})

test('不带 -X 时按有无请求体推导方法', () => {
  assert.equal(parseCurl("curl https://a.io/x -d 'a=1'").method, 'POST')
  assert.equal(parseCurl('curl https://a.io/x').method, 'GET')
})

test('-u 转 Basic 认证头', () => {
  const result = parseCurl('curl -u user:pass https://a.io/x')
  assert.equal(result.headers.Authorization, 'Basic dXNlcjpwYXNz')
})

test('-G 把请求体拼进查询串并清空 body', () => {
  const result = parseCurl('curl -G https://a.io/s -d a=1 -d b=2')
  assert.equal(result.url, 'https://a.io/s?a=1&b=2')
  assert.equal(result.body, '')
})

test('反斜杠续行与 # 注释都能忽略', () => {
  const result = parseCurl('curl https://a.io/x \\\n  -H "X-A: 1" \\\n  -X PUT\n# 取详情')
  assert.equal(result.method, 'PUT')
  assert.equal(result.headers['X-A'], '1')
})

test('单双引号混合：双引号内的反斜杠转义生效', () => {
  const result = parseCurl(`curl 'https://a.io/x' -d "{\\"k\\":\\"v\\"}"`)
  assert.equal(result.body, '{"k":"v"}')
})

test('同名请求头以最后一次为准，传输头被丢弃', () => {
  const result = parseCurl(
    "curl https://a.io/x -H 'X-A: 1' -H 'x-a: 2' -H 'Host: evil' -H 'Content-Length: 9'"
  )
  assert.deepEqual(result.headers, { 'x-a': '2' })
})

test('没有请求头的 JSON 体自动补 Content-Type', () => {
  assert.equal(parseCurl(`curl -d '{"a":1}' https://a.io/x`).headers['Content-Type'], 'application/json')
  assert.equal(
    parseCurl("curl -d 'a=1' https://a.io/x").headers['Content-Type'],
    'application/x-www-form-urlencoded'
  )
})

test('缺少 URL 与非法协议都报中文错误', () => {
  assert.throws(() => parseCurl('curl -X POST'), CurlError)
  assert.throws(() => parseCurl('curl ftp://a.io/x'), /http/)
  assert.throws(() => parseCurl(''), CurlError)
  assert.throws(() => parseCurl("curl https://a.io/x -H 'no-colon'"), /冒号/)
  assert.throws(() => parseCurl("curl 'https://a.io/x"), /引号/)
})

test('{{name}} 占位符原样保留，可用于运行时插值', () => {
  const result = parseCurl('curl https://a.io/devices/{{deviceId}}/points?k={{key}}')
  assert.equal(result.url, 'https://a.io/devices/{{deviceId}}/points?k={{key}}')
})

test('curlDraft 生成合法标识与展示名', () => {
  const draft = curlDraft(parseCurl('curl https://a.io/api/device-points?x=1'))
  assert.equal(draft.code, 'device_points')
  assert.equal(draft.name, 'GET /api/device-points')
  assert.equal(draft.method, 'GET')

  const nested = curlDraft(parseCurl('curl https://a.io/devices/{{id}}'))
  assert.equal(nested.code, 'devices')

  const numbered = curlDraft(parseCurl('curl https://a.io/v1/12345'), { fallbackCode: 'api_9' })
  assert.match(numbered.code, /^[A-Za-z_][A-Za-z0-9_]*$/)
})

test('不带参数的 curl 片段不会把程序名当 URL', () => {
  assert.deepEqual(tokenizeCurl('  curl   https://a.io/x  '), ['https://a.io/x'])
  assert.deepEqual(tokenizeCurl('$ curl https://a.io/x'), ['https://a.io/x'])
})
