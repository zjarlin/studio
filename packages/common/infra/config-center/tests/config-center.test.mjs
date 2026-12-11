// 配置中心的回归测试：构建期解析、归一化白名单、失败回落。
// 这些断言对应三种真实事故：环境变量漏写导致 apiBase 变 undefined、
// 脏配置把布尔开关写成字符串、配置接口超时让首屏白屏。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_LOGIN_CONFIGURATION,
  normalizeApiBase,
  normalizeLoginConfiguration,
  readEnvelope,
  normalizeBasePath,
  normalizeRuntimeConfiguration,
  readBuildConfiguration,
  resolveRuntimeConfigUrl,
  validateLoginConfiguration
} from '../frontend/app-config/index.ts'

const build = {
  appId: 'application',
  basePath: '/',
  apiBase: '/admin-api',
  dataMode: 'api',
  runtimeConfigPath: '/system/app-config',
  title: ''
}

test('构建期缺 VITE_APP_ID 直接报错，API 地址缺省为同源前缀', () => {
  assert.throws(() => readBuildConfiguration({ VITE_API_BASE: '/admin-api' }), /VITE_APP_ID/)
  assert.equal(readBuildConfiguration({ VITE_APP_ID: 'app' }).apiBase, '/admin-api')
  assert.throws(
    () => readBuildConfiguration({ VITE_APP_ID: 'has space', VITE_API_BASE: '/admin-api' }),
    /只能包含/
  )
})

test('静态部署文件可替换构建时的 API 地址，留空沿用构建值', () => {
  const env = { VITE_APP_ID: 'example', VITE_API_BASE: '/admin-api' }
  assert.equal(readBuildConfiguration(env, { apiBase: '' }).apiBase, '/admin-api')
  const apiBase = 'https://api.example.test/v2'
  assert.equal(readBuildConfiguration(env, { apiBase }).apiBase, apiBase)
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

test('运行期 apiBase 只接受安全的同源路径或 http/https 地址', () => {
  assert.equal(normalizeApiBase('/admin-api/', '/fallback'), '/admin-api')
  assert.equal(normalizeApiBase('https://example.com/admin-api/', '/fallback'), 'https://example.com/admin-api')
  assert.equal(normalizeApiBase('//example.com/admin-api', '/fallback'), '/fallback')
  assert.equal(normalizeApiBase('https://user:pass@example.com/admin-api', '/fallback'), '/fallback')
  assert.equal(normalizeApiBase('https://example.com/admin-api?token=secret', '/fallback'), '/fallback')
  assert.equal(normalizeApiBase('javascript:alert(1)', '/fallback'), '/fallback')
})

test('归一化只认白名单里的键，多余字段与脏类型全部落回默认值', () => {
  const defaults = { title: 'T', showTagsView: true, footer: '' }
  const result = normalizeRuntimeConfiguration(
    { title: '远端', showTagsView: 'false', footer: 42, unexpected: 'x' },
    defaults
  )
  assert.deepEqual(result, { title: '远端', showTagsView: true, footer: '' })
})

test('标题的空串视为「没配」，回落到构建期默认值（应用身份不许写进种子）', async () => {
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
  // 三种「后端没给标题」的形状：空串（种子行被清空后的真实形状）、全空、纯空白。
  // 回落目标必须是构建期默认值 —— 也就是仓库根 .env 的 `APP_TITLE`。
  for (const remote of [{ title: '' }, {}, { title: '   ' }]) {
    const center = createConfigurationCenter({
      build,
      defaults: { title: '构建期标题' },
      fetcher: async () => new Response(JSON.stringify(remote))
    })
    await center.load()
    assert.equal(center.source, 'remote')
    assert.equal(center.value.title, '构建期标题', `远端 ${JSON.stringify(remote)} 应回落到构建期标题`)
  }

  // 反面：真有内容时仍然以后端为准（别把归一化写成「永远用默认值」）。
  const center = createConfigurationCenter({
    build,
    defaults: { title: '构建期标题' },
    fetcher: async () => new Response(JSON.stringify({ title: '远端标题' }))
  })
  await center.load()
  assert.equal(center.value.title, '远端标题')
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
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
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
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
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
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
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
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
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

// —— 登录页展示配置（`login.mjs`）——
//
// 契约放在配置中心而不是登录页包里：`@zjarlin/ui-kit` 的配置端口只需要形状，
// `@zjarlin/login-ui` 需要归一化与校验；两边共用同一份，避免 ui-kit 反向依赖功能包。
// 这三条对应真实事故：历史偏好写坏一个字段导致整页回默认值、`javascript:` 图片地址被当资源、
// CLI 参数拼写错误静默进入生成结果。

test('登录页偏好：损坏字段回落默认值，合法自定义保留', () => {
  assert.deepEqual(normalizeLoginConfiguration(undefined), DEFAULT_LOGIN_CONFIGURATION)
  const application = { ...DEFAULT_LOGIN_CONFIGURATION, formTitle: '应用登录', showTenant: true }
  const result = normalizeLoginConfiguration(
    {
      layout: 'centered',
      formTitle: null,
      showTenant: 'false',
      backgroundOverlay: Infinity,
      heroImage: 'javascript:alert(1)'
    },
    application
  )
  assert.equal(result.layout, 'centered')
  assert.equal(result.formTitle, '应用登录')
  assert.equal(result.showTenant, true)
  assert.equal(result.heroImage, '')
  assert.equal(result.backgroundOverlay, 0.25)
  assert.deepEqual(normalizeLoginConfiguration([]), DEFAULT_LOGIN_CONFIGURATION)
})

test('登录页配置校验：未知字段、错类型、非受支持协议、账号密码型 URL 全部报错', () => {
  for (const input of [
    null,
    [],
    { captchaEnabled: false },
    { showHero: 1 },
    { backgroundColor: 'red' },
    { backgroundImage: '//external.invalid/a.png' },
    { heroImage: 'https://name:pass@example.invalid/logo.png' }
  ]) {
    assert.throws(() => validateLoginConfiguration(input), /login configuration/)
  }
  assert.equal(
    validateLoginConfiguration({ backgroundImage: 'https://example.invalid/a.png' })
      .backgroundImage,
    'https://example.invalid/a.png'
  )
})

test('登录页归一化器是配置中心内置的：宿主不传 normalizers 也会递归收敛 login 段', async () => {
  const { createConfigurationCenter } = await import('../frontend/app-config/index.ts')
  const center = createConfigurationCenter({
    build,
    defaults: { title: '', login: DEFAULT_LOGIN_CONFIGURATION },
    fetcher: async () =>
      new Response(
        JSON.stringify({
          code: 0,
          data: { login: { layout: 'centered', showTenant: 'yes', heroTitle: '远程标题' } }
        })
      )
  })
  await center.load()
  const login = center.value.login
  assert.equal(center.source, 'remote')
  assert.equal(login.layout, 'centered')
  assert.equal(login.heroTitle, '远程标题')
  // 字符串冒充布尔值必须被丢掉，回落到内置默认值（而不是把 'yes' 当真值）。
  assert.equal(login.showTenant, DEFAULT_LOGIN_CONFIGURATION.showTenant)
  // 没下发的字段仍取内置默认值，而不是 undefined。
  assert.equal(login.formTitle, DEFAULT_LOGIN_CONFIGURATION.formTitle)
})
