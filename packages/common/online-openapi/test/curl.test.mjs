import test from 'node:test'
import assert from 'node:assert/strict'
import { CurlError, buildCurl, curlDraft, isSensitiveHeader, parseCurl, tokenizeCurl } from '../frontend/curl.mjs'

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

/* ------------------------- 反向：接口配方 → curl ------------------------- */

test('buildCurl 输出的就是用户示例那条 GET', () => {
  assert.equal(
    buildCurl({ method: 'get', url: 'https://jsonplaceholder.typicode.com/users' }),
    "curl --request GET 'https://jsonplaceholder.typicode.com/users'"
  )
})

test('GET/HEAD 不输出请求体，其它方法带 --data-raw', () => {
  const body = '{"a":1}'
  assert.equal(buildCurl({ method: 'GET', url: 'https://a.io/x', body }), "curl --request GET 'https://a.io/x'")
  assert.equal(buildCurl({ method: 'HEAD', url: 'https://a.io/x', body }), "curl --request HEAD 'https://a.io/x'")
  assert.equal(
    buildCurl({ method: 'POST', url: 'https://a.io/x', body }),
    "curl --request POST 'https://a.io/x' \\\n  --data-raw '{\"a\":1}'"
  )
  // 只有空白的请求体等于没有：不要输出一个空的 --data-raw。
  assert.equal(
    buildCurl({ method: 'POST', url: 'https://a.io/x', body: '  ' }),
    "curl --request POST 'https://a.io/x'"
  )
})

test('buildCurl 每个请求头一行并跳过空头名', () => {
  const text = buildCurl({
    method: 'POST',
    url: 'https://a.io/x',
    headers: { 'Content-Type': 'application/json', '  ': 'dropped', 'X-A': '1' },
    body: '{}'
  })
  assert.equal(
    text,
    [
      "curl --request POST 'https://a.io/x'",
      "  --header 'Content-Type: application/json'",
      "  --header 'X-A: 1'",
      "  --data-raw '{}'"
    ].join(' \\\n')
  )
})

test('buildCurl 与 parseCurl 往返一致（含单引号与占位符）', () => {
  const content = {
    method: 'PATCH',
    url: 'https://a.io/devices/{{deviceId}}/points?k={{key}}',
    headers: { 'Content-Type': 'application/json', 'X-Note': "it's fine" },
    body: '{"value":1}'
  }
  assert.deepEqual(parseCurl(buildCurl(content)), content)
})

test('buildCurl 的 GET 往返会丢掉请求体，与解析规则一致', () => {
  const text = buildCurl({ method: 'GET', url: 'https://a.io/x', body: '{"a":1}' })
  const parsed = parseCurl(text)
  assert.equal(parsed.method, 'GET')
  assert.equal(parsed.body, '')
})

test('maskSecrets 只打码凭据头，头名与其它值原样保留', () => {
  const masked = buildCurl(
    {
      method: 'GET',
      url: 'https://a.io/x',
      headers: {
        Authorization: 'Bearer secret',
        Cookie: 'sid=1',
        'X-Api-Key': 'k',
        'X-Token': 't',
        'X-Trace': 'ok'
      }
    },
    { maskSecrets: true }
  )
  assert.doesNotMatch(masked, /secret|sid=1|'k'|'t'/)
  assert.match(masked, /'Authorization: \*\*\*'/)
  assert.match(masked, /'Cookie: \*\*\*'/)
  assert.match(masked, /'X-Api-Key: \*\*\*'/)
  assert.match(masked, /'X-Token: \*\*\*'/)
  assert.match(masked, /'X-Trace: ok'/)
  // 打码文本不可回填：解析出来的头值只能是 ***。
  assert.equal(parseCurl(masked).headers.Authorization, '***')
})

test('isSensitiveHeader 判定只看头名', () => {
  for (const name of ['Authorization', 'authorization', 'Cookie', 'set-cookie', 'X-Api-Key', 'apikey', 'X-TOKEN'])
    assert.equal(isSensitiveHeader(name), true, name)
  // 含 token / api-key 的整词匹配沿用 openapi-workbench 的口径（子串命名也算敏感）；
  // 误判只会多打一次码，漏判会把凭据写进工单和截图，代价不对称。
  assert.equal(isSensitiveHeader('X-Tokenizer'), true)
  for (const name of ['Content-Type', 'X-Trace', '', undefined])
    assert.equal(isSensitiveHeader(name), false, String(name))
})

test('非法方法与空地址抛中文 CurlError', () => {
  assert.throws(() => buildCurl({ method: 'TRACE', url: 'https://a.io/x' }), CurlError)
  assert.throws(() => buildCurl({ method: 'GET', url: '   ' }), /没有接口地址/)
  assert.throws(() => buildCurl({ method: '', url: 'https://a.io/x' }), /不支持的请求方法/)
})
