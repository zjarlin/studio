import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequestClient } from './transport.mjs'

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
    async () => Response.json({ data: [] }),
    async () => Response.json({ code: null, data: [] })
  ]
  for (const fetcher of failures) {
    await assert.rejects(apiClient(fetcher, demo).get({ url: '/system/user/page' }))
  }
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
    ['get', '/system/user/profile/get'],
    ['put', '/system/user/profile/update'],
    ['put', '/system/user/profile/update-password']
  ]) {
    assert.equal(await client[method]({ url }), true)
    assert.deepEqual(calls.at(-1), { url: `/admin-api${url}`, method: method.toUpperCase() })
  }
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
