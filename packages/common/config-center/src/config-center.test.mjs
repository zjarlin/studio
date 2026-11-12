// 配置中心的回归测试：构建期解析、归一化白名单、失败回落。
// 这些断言对应三种真实事故：环境变量漏写导致 apiBase 变 undefined、
// 脏配置把布尔开关写成字符串、配置接口超时让首屏白屏。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  readEnvelope,
  normalizeBasePath,
  normalizeRuntimeConfiguration,
  readBuildConfiguration,
  resolveRuntimeConfigUrl
} from './index.ts'

const build = {
  appId: 'application',
  basePath: '/',
  apiBase: '/admin-api',
  dataMode: 'api',
  runtimeConfigPath: '/system/app-config',
  title: ''
}

test('构建期缺 VITE_APP_ID / VITE_API_BASE 直接报错，不产生 undefined 地址', () => {
  assert.throws(() => readBuildConfiguration({ VITE_API_BASE: '/admin-api' }), /VITE_APP_ID/)
  assert.throws(() => readBuildConfiguration({ VITE_APP_ID: 'app' }), /VITE_API_BASE/)
  assert.throws(
    () => readBuildConfiguration({ VITE_APP_ID: 'has space', VITE_API_BASE: '/admin-api' }),
    /只能包含/
  )
})

test('构建期解析：默认值与部署前缀归一化', () => {
  const parsed = readBuildConfiguration({ VITE_APP_ID: 'app', VITE_API_BASE: '/admin-api' })
  assert.equal(parsed.basePath, '/')
  assert.equal(parsed.dataMode, 'api')
  assert.equal(parsed.runtimeConfigPath, '/system/app-config')
  assert.equal(normalizeBasePath('admin'), '/admin/')
  assert.equal(normalizeBasePath('/admin/'), '/admin/')
  assert.equal(normalizeBasePath('/'), '/')
  assert.throws(() => normalizeBasePath('http://x/y'), /VITE_BASE_PATH/)
  assert.throws(
    () => readBuildConfiguration({ VITE_APP_ID: 'a', VITE_API_BASE: '/x', VITE_DATA_MODE: 'mock' }),
    /VITE_DATA_MODE/
  )
})

test('配置地址拼接同时支持根相对与绝对 apiBase', () => {
  assert.equal(resolveRuntimeConfigUrl('/admin-api', '/system/app-config'), '/admin-api/system/app-config')
  assert.equal(
    resolveRuntimeConfigUrl('https://example.com/admin-api/', 'system/app-config'),
    'https://example.com/admin-api/system/app-config'
  )
})

test('归一化只认白名单里的键，多余字段与脏类型全部落回默认值', () => {
  const defaults = { title: 'T', showTagsView: true, footer: '' }
  const result = normalizeRuntimeConfiguration(
    { title: '远端', showTagsView: 'false', footer: 42, unexpected: 'x' },
    defaults
  )
  assert.deepEqual(result, { title: '远端', showTagsView: true, footer: '' })
})

test('归一化对非对象输入返回默认值', () => {
  const defaults = { title: 'T' }
  for (const input of [undefined, null, 'x', 1, []]) {
    assert.deepEqual(normalizeRuntimeConfiguration(input, defaults), defaults)
  }
})

test('带归一化器的键走各自逻辑，不会被浅拷贝冲掉嵌套默认值', () => {
  const defaults = { login: { formTitle: 'A', showHero: true } }
  const result = normalizeRuntimeConfiguration(
    { login: { formTitle: 'B' } },
    defaults,
    {
      login: (value, fallback) => ({ ...fallback, ...(value ?? {}) })
    }
  )
  assert.deepEqual(result.login, { formTitle: 'B', showHero: true })
})

test('配置接口失败时不抛错，保持默认值与 fallback 来源', async () => {
  const { createConfigurationCenter } = await import('./index.ts')
  const center = createConfigurationCenter({
    build,
    defaults: { title: '默认标题' },
    fetcher: async () => {
      throw new Error('network down')
    }
  })
  await center.load()
  assert.equal(center.source, 'fallback')
  assert.equal(center.loaded, false)
  assert.equal(center.value.title, '默认标题')
})

test('配置接口成功时使用远端值，并接受平台包络与裸对象两种形状', async () => {
  const { createConfigurationCenter } = await import('./index.ts')
  const envelope = createConfigurationCenter({
    build,
    defaults: { title: '默认标题' },
    fetcher: async () => new Response(JSON.stringify({ code: 0, data: { title: '远端' } }))
  })
  await envelope.load()
  assert.equal(envelope.source, 'remote')
  assert.equal(envelope.value.title, '远端')

  const bare = createConfigurationCenter({
    build,
    defaults: { title: '默认标题' },
    fetcher: async () => new Response(JSON.stringify({ title: '裸对象' }))
  })
  await bare.load()
  assert.equal(bare.value.title, '裸对象')
})

test('非 2xx 与超时都按失败处理', async () => {
  const { createConfigurationCenter } = await import('./index.ts')
  const failed = createConfigurationCenter({
    build,
    defaults: { title: 'D' },
    fetcher: async () => new Response('boom', { status: 502 })
  })
  await failed.load()
  assert.equal(failed.source, 'fallback')

  const slow = createConfigurationCenter({
    build,
    defaults: { title: 'D' },
    timeoutMs: 10,
    fetcher: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })
  })
  await slow.load()
  assert.equal(slow.source, 'fallback')
})

// 这条对应一次真实的误判：平台把「未登录 / 路由不存在」也回成 **HTTP 200** +
// `{"code":401,...,"data":null}`。旧实现只看「有没有 data 键」，于是端点没部署时
// `source` 也报 `remote`、值全是默认值 —— 一排绿灯，但配置根本没到。
test('平台包络按 code 判定，非 0 不算拿到配置', () => {
  const unauthorized = readEnvelope({ code: 401, msg: '未登录或令牌已失效', data: null })
  assert.equal(unauthorized.ok, false)
  assert.equal(unauthorized.code, 401)
  assert.match(unauthorized.error.message, /未登录/)

  const success = readEnvelope({ code: 0, data: { title: '远程标题' } })
  assert.deepEqual(success, { ok: true, value: { title: '远程标题' } })

  // 成功但没带 data：是空配置，交给默认值，不是错误。
  assert.deepEqual(readEnvelope({ code: 0 }), { ok: true, value: undefined })
})

test('没有 code 键的对象按裸配置接受，不误当包络解包', () => {
  // 静态托管 / 别的宿主实现给的是裸对象；`data` 只是配置里一个普通字段。
  assert.deepEqual(readEnvelope({ title: '裸对象', data: 'x' }), { ok: true, value: { title: '裸对象', data: 'x' } })
  for (const input of [null, 'x', 1, []]) {
    assert.equal(readEnvelope(input).ok, false)
  }
})

test('包络 code 非 0 时配置中心落回默认值而不是声称 remote', async () => {
  const { createConfigurationCenter } = await import('./index.ts')
  const center = createConfigurationCenter({
    build,
    defaults: { title: '默认标题' },
    fetcher: async () => new Response(JSON.stringify({ code: 401, msg: '未登录或令牌已失效', data: null }))
  })
  await center.load()
  assert.equal(center.source, 'fallback')
  assert.equal(center.loaded, false)
  assert.equal(center.value.title, '默认标题')
  assert.match(String(center.error?.message), /未登录/)
})
