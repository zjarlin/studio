import { describe, expect, test } from 'bun:test'
import { platformError, type CallContext } from '@zjarlin/platform-http/shared'
import { LegacyHttpApplication } from '../backend/legacy-app.ts'
import { NOT_HANDLED } from '../shared/index.ts'
import type {
  LegacyRouteModule,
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

  test('reserved runtime 错误保留平台码和原始文案（HTTP 200）', async () => {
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

    // 业务错误：HTTP 200 + body.code 400（JVM 的信封协议，见 `legacy-app.ts` 的
    // `errorResponse` 注释）。改成真实 HTTP 400 会让前端丢掉 `msg`。
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '分页范围非法',
    })
  })

  test('资源编码非法百分号时返回参数错误而不是内部错误', async () => {
    const app = createLegacyApp({ contexts: new RecordingContexts() })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/runtime-crud/%E0%A4%A/metadata'))

    expect(response.status).toBe(200)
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

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '缺少主键',
    })
  })

  /**
   * 「路由没注册」与「资源查不到」必须是两条不同的结果。
   *
   * JVM 上这两个分支分属两处代码：`StatusPages` 的 `status(NotFound)` 真回
   * HTTP 404 + `请求地址不存在`；而 `NotFoundException`（`请求资源不存在` /
   * `资源不存在`）被 `exception<PlatformException>` 接住，回 **HTTP 200** + body 里的码。
   *
   * 合成一条的代价不是「不够精确」：前端把 404 直接当成「端点没迁」，把 200+404
   * 当成「数据被删了」，两种故障的排查方向完全不同。
   */
  test('没有模块认领的路径是真 HTTP 404 请求地址不存在', async () => {
    const app = createLegacyApp({ contexts: new RecordingContexts() })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dict-data/simple-list'))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({
      code: 404,
      data: null,
      msg: '请求地址不存在',
    })
  })

  test('前缀之外与模块回 NOT_HANDLED 都归为路由未注册', async () => {
    const unhandled: LegacyRouteModule = {
      routeKey: '/system/dict-data',
      async handle() {
        return NOT_HANDLED
      },
    }
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [unhandled] })

    for (const url of [
      // 模块存在但不认这条子路径
      'http://example.test/admin-api/system/dict-data/create',
      // 连 API_PREFIX 都不对
      'http://example.test/nope',
    ]) {
      const response = await app.handleRequest(new Request(url))
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ code: 404, data: null, msg: '请求地址不存在' })
    }
  })

  test('业务 notFound 走 HTTP 200：文案与路由未注册不同', async () => {
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [{
        routeKey: '/system/dict-data',
        async handle() {
          throw platformError('notFound', '资源不存在')
        },
      }],
    })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dict-data/get'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ code: 404, data: null, msg: '资源不存在' })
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
  readonly modules?: readonly LegacyRouteModule[]
}): LegacyHttpApplication {
  return new LegacyHttpApplication({
    apiPrefix: '/admin-api',
    auth: options.auth ?? defaultAuth,
    runtime: options.runtime ?? defaultRuntime,
    contexts: options.contexts,
    ...(options.modules === undefined ? {} : { modules: options.modules }),
  })
}
