import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequestClient } from '../frontend/session-client.mjs'
import {
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers
} from '@zjarlin/json-kit/shared'

const apiClient = (
  fetcher,
  demo = {
    request: () => {
      throw new Error('unexpected demo request')
    }
  }
) =>
  createRequestClient({
    mode: 'api',
    apiBase: '/admin-api/',
    session: () => ({ accessToken: 'test-token', tenantId: 7 }),
    demo,
    fetcher
  })

test('API 处理内联参数、数组查询、token 与 tenant 请求头并解包业务数据', async () => {
  const client = apiClient(async (url, options) => {
    assert.equal(
      url,
      '/admin-api/system/user/get?id=2&ids=1&ids=3&createTime=2026-01-01&createTime=2026-02-01'
    )
    assert.equal(options.headers.get('Authorization'), 'Bearer test-token')
    assert.equal(options.headers.get('tenant-id'), '7')
    return Response.json({ code: 0, data: { id: 2 } })
  })
  assert.deepEqual(
    await client.get({
      url: '/system/user/get?id=2',
      params: { ids: [1, 3], createTime: ['2026-01-01', '2026-02-01'], unused: undefined }
    }),
    { id: 2 }
  )
})

test('DELETE 的查询参数进 URL，不序列化成请求体', async () => {
  const calls = []
  const client = apiClient(async (url, options) => {
    calls.push({ url, method: options.method, body: options.body, headers: options.headers })
    return Response.json({ code: 0, data: false })
  })
  assert.equal(await client.delete({ url: '/system/menu/delete?id=7' }), false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/admin-api/system/menu/delete?id=7')
  assert.equal(calls[0].method, 'DELETE')
  assert.equal(calls[0].body, undefined)
  assert.equal(calls[0].headers.get('tenant-id'), '7')
})

test('API 网络、HTTP、业务和协议错误全部拒绝且不回退到演示', async () => {
  let demoCalls = 0
  const demo = {
    request: () => {
      demoCalls += 1
      return []
    }
  }
  const failures = [
    async () => {
      throw new Error('network failed')
    },
    async () => new Response('failure', { status: 503 }),
    async () => Response.json({ code: 401, msg: '认证失效' }),
    async () => Response.json({ code: null, data: [] })
  ]
  for (const fetcher of failures) {
    await assert.rejects(apiClient(fetcher, demo).get({ url: '/system/user/page' }))
  }
  // 官方 Elysia 的 2xx JSON 没有 {code,data,msg}，直接就是业务数据。
  const official = apiClient(async () => Response.json([{ id: 1 }]), demo)
  assert.deepEqual(await official.get({ url: '/system/user/page' }), [{ id: 1 }])
  assert.equal(demoCalls, 0)
})

test('上传使用 FormData 且保留业务信封，下载检查 JSON 业务错误', async () => {
  const form = new FormData()
  form.append('file', new Blob(['hello']), 'hello.txt')
  const client = apiClient(async (_url, options) => {
    assert.equal(options.body, form)
    assert.equal(options.headers.has('Content-Type'), false)
    return Response.json({ code: 0, data: 'uploaded-file' })
  })
  assert.deepEqual(await client.upload({ url: '/infra/file/upload', data: form }), {
    code: 0,
    data: 'uploaded-file'
  })
  const error = apiClient(async () => Response.json({ code: 403, msg: '不可导出' }))
  await assert.rejects(error.download({ url: '/system/user/export-excel' }), /不可导出/)
})

test('演示模式没有网络请求，上传返回同样的信封；无效模式报错', async () => {
  const client = createRequestClient({
    mode: 'demo',
    apiBase: '',
    session: () => ({}),
    demo: { request: async () => 'local-file' },
    fetcher: () => {
      throw new Error('unexpected network')
    }
  })
  assert.deepEqual(await client.upload({ url: '/infra/file/upload' }), {
    code: 0,
    data: 'local-file'
  })
  assert.throws(() => createRequestClient({ mode: 'unknown' }), /dataMode/)
})

test('认证失效保留 HTTP 与业务状态，调用方能够清除失效会话', async () => {
  const http = apiClient(async () => new Response(null, { status: 401 }))
  await assert.rejects(http.get({ url: '/system/user/profile/get' }), { status: 401 })
  const business = apiClient(async () => Response.json({ code: '401', msg: '登录已过期' }))
  await assert.rejects(business.get({ url: '/system/user/profile/get' }), { code: '401' })
})

test('业务演示模式的登录、权限和个人资料始终请求原后端', async () => {
  const calls = []
  const client = createRequestClient({
    mode: 'demo',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'backend-token' }),
    demo: {
      request: () => {
        throw new Error('认证接口不得使用本地数据')
      }
    },
    fetcher: async (url, options) => {
      calls.push({ url, method: options.method })
      assert.equal(options.headers.get('Authorization'), 'Bearer backend-token')
      return Response.json({ code: 0, data: true })
    }
  })
  for (const [method, url] of [
    ['post', '/system/auth/login'],
    ['post', '/system/auth/logout'],
    ['get', '/system/auth/get-permission-info'],
    ['get', '/system/captcha/config'],
    ['get', '/system/user/profile/get'],
    ['put', '/system/user/profile/update'],
    ['put', '/system/user/profile/update-password']
  ]) {
    assert.equal(await client[method]({ url }), true)
    assert.deepEqual(calls.at(-1), { url: `/admin-api${url}`, method: method.toUpperCase() })
  }
})

test('业务演示模式验证码保留 Anji 原始响应，失败不会进入演示数据', async () => {
  const calls = []
  const response = { repCode: '6111', repMsg: '验证失败', repData: null }
  const client = createRequestClient({
    mode: 'demo',
    apiBase: '/admin-api',
    session: () => ({}),
    demo: {
      request: () => {
        throw new Error('验证码不得使用本地数据')
      }
    },
    fetcher: async (url) => {
      calls.push(url)
      return Response.json(response)
    }
  })
  for (const url of ['/system/captcha/get', '/system/captcha/check']) {
    assert.deepEqual(await client.postOriginal({ url }), response)
  }
  assert.deepEqual(calls, ['/admin-api/system/captcha/get', '/admin-api/system/captcha/check'])
})

test('业务演示模式显式上传头像到后端，后端失败不回退本地', async () => {
  let demoCalls = 0
  const form = new FormData()
  form.append('file', new Blob(['avatar']), 'avatar.png')
  const options = { url: '/infra/file/upload', mode: 'api', data: form }
  const clientOptions = {
    mode: 'demo',
    apiBase: '/admin-api',
    session: () => ({}),
    demo: {
      request: async () => {
        demoCalls += 1
        return 'local-file'
      }
    }
  }
  const client = createRequestClient({
    ...clientOptions,
    fetcher: async (url, request) => {
      assert.equal(url, '/admin-api/infra/file/upload')
      assert.equal(request.body, form)
      return Response.json({ code: 0, data: '/files/avatar.png' })
    }
  })
  assert.deepEqual(await client.upload(options), { code: 0, data: '/files/avatar.png' })
  const failedClient = createRequestClient({
    ...clientOptions,
    fetcher: async () => new Response(null, { status: 503 })
  })
  await assert.rejects(failedClient.upload(options), { status: 503 })
  await assert.rejects(failedClient.post({ url: '/system/auth/login' }), { status: 503 })
  assert.equal(demoCalls, 0)
})

test('HTTP 401 触发一次刷新并原样重放请求', async () => {
  const seen = []
  let refreshes = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale-token' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async (url, options) => {
      seen.push(options.headers.get('Authorization'))
      return seen.length === 1
        ? new Response(null, { status: 401 })
        : Response.json({ code: 0, data: 'ok' })
    }
  })
  assert.equal(await client.get({ url: '/system/user/profile/get' }), 'ok')
  assert.equal(refreshes, 1)
  assert.deepEqual(seen, ['Bearer stale-token', 'Bearer stale-token'])
})

test('业务码 401 触发刷新；刷新失败时抛出原始错误', async () => {
  let refreshes = 0
  const recovered = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async () =>
      refreshes === 0
        ? Response.json({ code: 401, msg: '过期' })
        : Response.json({ code: 0, data: 7 })
  })
  assert.equal(await recovered.get({ url: '/system/user/page' }), 7)
  assert.equal(refreshes, 1)

  const failed = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => false,
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async () => Response.json({ code: 401, msg: '登录已过期' })
  })
  await assert.rejects(failed.get({ url: '/system/user/page' }), { code: 401 })
})

test('并发 401 只触发一次刷新，全部请求重放成功', async () => {
  let refreshes = 0
  const attempts = new Map()
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async (url) => {
      const count = (attempts.get(url) ?? 0) + 1
      attempts.set(url, count)
      return count === 1
        ? new Response(null, { status: 401 })
        : Response.json({ code: 0, data: url })
    }
  })
  const results = await Promise.all([
    client.get({ url: '/system/user/get?id=1' }),
    client.get({ url: '/system/role/get?id=2' }),
    client.get({ url: '/system/dept/get?id=3' })
  ])
  assert.equal(refreshes, 1)
  assert.deepEqual(results, [
    '/admin-api/system/user/get?id=1',
    '/admin-api/system/role/get?id=2',
    '/admin-api/system/dept/get?id=3'
  ])
})

test('租户分叉的 403 先续期再重放；续期后会话已对齐就成功', async () => {
  // 后端判据是「请求头 tenant-id 与令牌里的 tenantId 不等」，回 403。这里用注入的
  // `tenantDrifted` 造这条形状（不依赖真的解 JWT），断言的是「续期 → 重放」这条路径。
  let session = { accessToken: 'token-tenant-1', tenantId: '1' }
  let attempts = 0
  let refreshes = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ ...session }),
    tenantDrifted: (credentials) => String(credentials.tenantId) !== '2002',
    refreshSession: async () => {
      refreshes += 1
      // 续期是服务端按**库里的当前租户**重签，未来这里由 `updateSessionTokens` 落盘。
      session = { accessToken: 'token-tenant-2002', tenantId: '2002' }
      return true
    },
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async () =>
      attempts++ === 0
        ? Response.json({ code: 403, msg: '您无权访问该租户的数据' })
        : Response.json({ code: 0, data: 'ok' })
  })
  assert.equal(await client.get({ url: '/system/auth/get-permission-info' }), 'ok')
  assert.equal(refreshes, 1)
  assert.equal(attempts, 2)
})

test('续期也没把租户对齐时抛带 tenantDrift 的错误，不再空跑一次重放', async () => {
  // 刷新接口是匿名的：失败/被拒时会话租户和令牌租户都还是旧值。这种情况重放一次
  // 必然还是 403，只会多一条同样的红条 —— 所以要把「已知是分叉但没救回来」显式带出来，
  // 策略层据此清会话回登录页。
  let attempts = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale', tenantId: '1' }),
    tenantDrifted: (credentials) => String(credentials.tenantId) !== '2002',
    refreshSession: async () => true,
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async () => {
      attempts += 1
      return Response.json({ code: 403, msg: '您无权访问该租户的数据' })
    }
  })
  await assert.rejects(client.get({ url: '/system/user/page' }), {
    code: 403,
    tenantDrift: true
  })
  assert.equal(attempts, 1)
})

test('业务 403 在租户没分叉时不续期、不重放（真的没权限）', async () => {
  let refreshes = 0
  let attempts = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'token', tenantId: '2002' }),
    tenantDrifted: () => false,
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: {
      request: () => {
        throw new Error('unexpected')
      }
    },
    fetcher: async () => {
      attempts += 1
      return Response.json({ code: 403, msg: '不可导出' })
    }
  })
  await assert.rejects(client.get({ url: '/system/user/export' }), { code: 403 })
  assert.equal(refreshes, 0)
  assert.equal(attempts, 1)
})

/**
 * 19 位整数保真：HTTP 正文里的数字仍是 `number`（形状不变），原文进旁表。
 *
 * 这两条钉的是**真实通道**，不是旁表本身：把 `transport.mjs` 的读取改回
 * `response.json()`，或把写入改回 `JSON.stringify()`，它们立刻变红。
 */
test('API 响应读取保留超安全整数原文，并在提交时按原文写回', async () => {
  const big = '9007199254740993'
  const client = apiClient(async () =>
    new Response(`{"code":0,"data":{"configuration":{"events":[{"condition":{"value":${big}}}]}}}`, {
      headers: { 'Content-Type': 'application/json' }
    })
  )
  const data = await client.get({ url: '/iot/device/assembly/latest' })
  const condition = data.configuration.events[0].condition
  assert.equal(typeof condition.value, 'number')
  assert.equal(String(condition.value), '9007199254740992')
  assert.match(stringifyJsonPreservingIntegers(condition), new RegExp(`"value":${big}}$`))
})

test('API 请求体按旁表原文写数字，不把阈值舍成相邻 double', async () => {
  const big = '9007199254740993'
  const body = parseJsonPreservingIntegers(
    `{"events":[{"condition":{"value":${big}}}]}`
  )
  const client = apiClient(async (_url, options) => {
    assert.equal(options.body, `{"events":[{"condition":{"value":${big}}}]}`)
    return Response.json({ code: 0, data: true })
  })
  assert.equal(await client.post({ url: '/iot/device/assembly/save', data: body }), true)
})

test('Eden 的 JSON 写请求使用 application/json，并透传调用方请求头', async () => {
  const seen = []
  const client = apiClient(async (url, options) => {
    seen.push({ url, headers: options.headers, body: options.body })
    return Response.json({ ok: true })
  })
  assert.deepEqual(await client.post({
    url: '/system/menu/metadata/sync',
    data: { schemaVersion: 1, menus: [] },
    headers: { 'x-trace-id': 'trace-1' }
  }), { ok: true })
  assert.equal(seen[0].headers.get('content-type'), 'application/json')
  assert.equal(seen[0].headers.get('x-trace-id'), 'trace-1')
  assert.deepEqual(JSON.parse(seen[0].body), { schemaVersion: 1, menus: [] })
})

test('Eden 的 PUT / POST 把查询参数放进 URL，不写进请求体', async () => {
  const seen = []
  const client = apiClient(async (url, options) => {
    seen.push({ url, method: options.method, body: options.body })
    return Response.json({ ok: true })
  })
  assert.deepEqual(await client.put({
    url: '/iot/device/assembly/save?id=9',
    data: { revision: 3 }
  }), { ok: true })
  assert.deepEqual(await client.post({ url: '/iot/device/assembly/save?id=10' }), { ok: true })

  assert.equal(seen[0].url, '/admin-api/iot/device/assembly/save?id=9')
  assert.equal(seen[0].method, 'PUT')
  assert.deepEqual(JSON.parse(seen[0].body), { revision: 3 })

  assert.equal(seen[1].url, '/admin-api/iot/device/assembly/save?id=10')
  assert.equal(seen[1].method, 'POST')
  assert.equal(seen[1].body, undefined)
})

/**
 * Eden 这类客户端需要自己决定 HTTP 状态与正文，`raw` 是策略层的唯一出口。
 *
 * 会话失败（401 / 租户分叉 403）必须抛错而不是返回 Response：宿主的
 * `invoke` 只有 catch 到带 `status` / `tenantDrift` 的错误才会清会话、跳登录页。
 * 返回 401 Response 会让页面停在原地并每页刷一条红条。
 */
test('raw 成功时解旧信封为裸 data，并保留鉴权与租户头', async () => {
  const seen = []
  const client = apiClient(async (url, options) => {
    seen.push({ url, headers: options.headers })
    return Response.json({ code: 0, data: { page: 1 }, msg: '' })
  })
  const response = await client.raw({ url: '/tunnel/list', method: 'GET', params: { page: 2 } })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { page: 1 })
  assert.equal(seen[0].url, '/admin-api/tunnel/list?page=2')
  assert.equal(seen[0].headers.get('Authorization'), 'Bearer test-token')
  assert.equal(seen[0].headers.get('tenant-id'), '7')
})

test('raw 的 HTTP 401 刷新一次后重放，成功返回裸数据', async () => {
  let refreshes = 0
  let attempts = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => {
      attempts += 1
      return attempts === 1
        ? new Response(null, { status: 401 })
        : Response.json({ ok: true })
    }
  })
  const response = await client.raw({ url: '/tunnel/list', method: 'GET' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal(refreshes, 1)
  assert.equal(attempts, 2)
})

test('raw 并发 401 只触发一次刷新，各自拿到自己的最终响应', async () => {
  let refreshes = 0
  let attempts = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async (url) => {
      attempts += 1
      return attempts <= 3
        ? new Response(null, { status: 401 })
        : Response.json({ url })
    }
  })
  const responses = await Promise.all([
    client.raw({ url: '/tunnel/overview', method: 'GET' }),
    client.raw({ url: '/tunnel/list', method: 'GET' }),
    client.raw({ url: '/tunnel/health', method: 'GET' })
  ])
  assert.deepEqual(
    await Promise.all(responses.map((response) => response.json())),
    [
      { url: '/admin-api/tunnel/overview' },
      { url: '/admin-api/tunnel/list' },
      { url: '/admin-api/tunnel/health' }
    ]
  )
  assert.equal(refreshes, 1)
  assert.equal(attempts, 6)
})

test('raw 的 HTTP 401 刷新失败时抛带 status 的错，交给策略层清会话', async () => {
  let refreshes = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return false
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => new Response(null, { status: 401 })
  })
  await assert.rejects(client.raw({ url: '/tunnel/overview', method: 'GET' }), (error) => error.status === 401)
  assert.equal(refreshes, 1)
})

test('raw 的业务码 401 先刷新再重放', async () => {
  let refreshes = 0
  let attempts = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => {
      attempts += 1
      return attempts === 1
        ? Response.json({ code: 401, msg: '登录已过期' })
        : Response.json({ code: 0, data: { ok: true } })
    }
  })
  const response = await client.raw({ url: '/tunnel/overview', method: 'GET' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal(refreshes, 1)
  assert.equal(attempts, 2)
})

test('raw 的业务码 401 刷新失败时抛原文案，不吞成通用错误', async () => {
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale' }),
    refreshSession: async () => false,
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => Response.json({ code: 401, msg: '登录已过期' })
  })
  await assert.rejects(
    client.raw({ url: '/tunnel/overview', method: 'GET' }),
    (error) => error.status === 401 && error.message === '登录已过期'
  )
})

test('raw 的租户分叉 403 续期对齐后重放，没对齐时抛 tenantDrift', async () => {
  let session = { accessToken: 'stale', tenantId: '1' }
  let refreshes = 0
  let attempts = 0
  const healing = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ ...session }),
    tenantDrifted: (credentials) => String(credentials.tenantId) !== '2002',
    refreshSession: async () => {
      refreshes += 1
      session = { accessToken: 'fresh', tenantId: '2002' }
      return true
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => {
      attempts += 1
      return attempts === 1
        ? Response.json({ code: 403, msg: '您无权访问该租户的数据' })
        : Response.json({ code: 0, data: { ok: true } })
    }
  })
  const response = await healing.raw({ url: '/tunnel/list', method: 'GET' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal(refreshes, 1)
  assert.equal(attempts, 2)

  const stuck = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'stale', tenantId: '1' }),
    tenantDrifted: (credentials) => String(credentials.tenantId) !== '2002',
    refreshSession: async () => true,
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => Response.json({ code: 403, msg: '您无权访问该租户的数据' })
  })
  await assert.rejects(
    stuck.raw({ url: '/tunnel/list', method: 'GET' }),
    (error) => error.tenantDrift === true && error.status === 403
  )
})

test('raw 的业务码 403 在租户未分叉时保留 403 Response，不刷新', async () => {
  let refreshes = 0
  const client = createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'token-1', tenantId: '2002' }),
    tenantDrifted: (credentials) => String(credentials.tenantId) !== '2002',
    refreshSession: async () => {
      refreshes += 1
      return true
    },
    demo: { request: () => { throw new Error('unexpected') } },
    fetcher: async () => Response.json({ code: 403, msg: '不可导出' })
  })
  const response = await client.raw({ url: '/tunnel/overview', method: 'GET' })
  assert.equal(response.status, 403)
  assert.equal(refreshes, 0)
  assert.equal((await response.json()).msg, '不可导出')
})

test('API 数据自带非数字 code 字段时按裸数据返回，不误判成业务错误', async () => {
  // `/runtime-crud/<resource>/metadata` 的响应以资源标识开头：
  // `{ code: 'system_role', menu, option }`。它既没有 `data` 也没有 `msg`，
  // `code` 也不是数字 —— 不能按旧协议信封解包，否则页面显示
  // 「API 业务错误：system_role」。
  const metadata = {
    code: 'system_role',
    menu: { name: '角色管理', path: 'role-page', parentPath: '/system' },
    option: { title: '角色管理', column: [] }
  }
  const client = apiClient(async () => Response.json(metadata))
  assert.deepEqual(await client.get({ url: '/runtime-crud/system_role/metadata' }), metadata)
})

test('raw 在演示数据通道直接交回模型，不按信封解包', async () => {
  const client = createRequestClient({
    mode: 'demo',
    apiBase: '/admin-api',
    session: () => ({}),
    demo: {
      request: async () => ({ code: 'demo-collection', items: [] })
    },
    fetcher: async () => {
      throw new Error('演示通道不应发网络请求')
    }
  })
  const response = await client.raw({ url: '/tunnel/list', method: 'GET' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { code: 'demo-collection', items: [] })
})
