import { describe, expect, test } from 'bun:test'
import { platformError, type CallContext } from '@zjarlin/platform-http/shared'
import { LegacyHttpApplication } from '../backend/legacy-app.ts'
import type {
  SystemAuthApi,
  SystemRequestContextResolver,
  SystemRuntimeApi,
} from '../shared/index.ts'

const ANONYMOUS: CallContext = {
  principal: null,
  visitTenantId: 2002,
  accessToken: null,
}

const AUTHENTICATED: CallContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: 2002,
    permissions: ['orders:read'],
    roles: ['operator'],
  },
  visitTenantId: 2002,
  accessToken: 'access-token',
}

describe('旧管理端 REST 适配器', () => {
  test('公共登录忽略认证头并使用统一信封', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/auth/login', {
      method: 'POST',
      headers: { authorization: 'Bearer malformed' },
      body: JSON.stringify({ username: 'operator', password: 'secret' }),
    }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      code: 0,
      data: { userId: 7 },
      msg: '',
    })
    expect(contexts.anonymousCalls).toBe(1)
    expect(contexts.authenticatedCalls).toBe(0)
  })

  test('受保护请求通过上下文解析器读取认证状态', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/user/profile/get'))

    expect(response.status).toBe(200)
    expect(contexts.authenticatedCalls).toBe(1)
    expect(await response.json()).toMatchObject({
      code: 0,
      data: { id: 7 },
    })
  })

  test('reserved runtime 错误保留平台状态码和原始文案', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({
      contexts,
      runtime: {
        ...defaultRuntime,
        async page() {
          throw platformError('validation', '分页范围非法')
        },
      },
    })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/runtime-crud/orders/page'))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '分页范围非法',
    })
  })

  test('资源编码非法百分号时返回参数错误而不是内部错误', async () => {
    const app = createLegacyApp({ contexts: new RecordingContexts() })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/runtime-crud/%E0%A4%A/metadata'))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '资源编码非法',
    })
  })

  test('删除缺少主键时在路由边界直接拒绝', async () => {
    const app = createLegacyApp({ contexts: new RecordingContexts() })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/runtime-crud/orders/delete', {
      method: 'DELETE',
    }))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '缺少主键',
    })
  })
})

class RecordingContexts implements SystemRequestContextResolver {
  anonymousCalls = 0
  authenticatedCalls = 0

  anonymous(): CallContext {
    this.anonymousCalls += 1
    return ANONYMOUS
  }

  async authenticated(): Promise<CallContext> {
    this.authenticatedCalls += 1
    return AUTHENTICATED
  }
}

const defaultAuth: SystemAuthApi = {
  async login() {
    return { userId: 7 }
  },
  async refresh() {
    return { userId: 7 }
  },
  async revoke() {
    return true
  },
  async permissionInfo() {
    return { permissions: ['orders:read'] }
  },
  async profile() {
    return { id: 7 }
  },
  async updateProfile() {
    return true
  },
  async updatePassword() {
    return true
  },
}

const defaultRuntime: SystemRuntimeApi = {
  async resources() {
    return []
  },
  async metadata(code) {
    return { code }
  },
  async page() {
    return { list: [], total: 0 }
  },
  async create() {
    return null
  },
  async update() {
    return true
  },
  async delete() {
    return true
  },
}

function createLegacyApp(options: {
  readonly contexts: SystemRequestContextResolver
  readonly auth?: SystemAuthApi
  readonly runtime?: SystemRuntimeApi
}): LegacyHttpApplication {
  return new LegacyHttpApplication({
    apiPrefix: '/admin-api',
    auth: options.auth ?? defaultAuth,
    runtime: options.runtime ?? defaultRuntime,
    contexts: options.contexts,
  })
}
