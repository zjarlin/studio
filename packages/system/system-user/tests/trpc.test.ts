import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import * as httpPlugin from '@zjarlin/platform-http/backend'
import { platformError, principal } from '@zjarlin/platform-http/shared'
import {
  createMenuRouter,
  type MenuCatalog,
  type MenuCatalogApi,
  type MenuDeclaration,
} from '../backend/index.ts'
import { catalogOf, declaration } from './support/declarations.ts'

/**
 * tRPC 半边的契约：三个过程与 REST 同参同语义，鉴权失败经 `guard` 归一成
 * `FORBIDDEN` / `UNAUTHORIZED`，输入形状由 zod 拦住。
 *
 * 用真的 `@zjarlin/platform-http` 实例而不是假 `procedure`：`http.procedure` 已预置
 * `guard`，鉴权与错误码翻译都在那一层。自己拼一个 `initTRPC` 就等于把要验证的东西
 * 换成测试里的实现。
 */

const SUPER_ADMIN_TOKEN = 'super-admin-token'
const VIEWER_TOKEN = 'viewer-token'

interface Harness {
  readonly call: (input: {
    readonly procedure: string
    readonly type: 'query' | 'mutation'
    readonly input?: unknown
    readonly token?: string | null
  }) => Promise<unknown>
  readonly calls: {
    readonly synchronize: MenuCatalog[]
    readonly hasDefaults: number[]
    readonly reset: number[]
  }
  close(): Promise<void>
}

/**
 * 起一个只装菜单 router 的最小 http 服务（内存调用，不监听端口）。
 *
 * `overrideApi` 用来在「记录实现」之外换一个会抛错的实现 —— 要证明服务层抛的平台错误
 * 经 `guard` 归一成 400 而不是降级成 500。不换整个 harness：那样两条断言会分别
 * 装配一次 http，而装配顺序本身的差异会让失败难以归因。
 */
async function startHarness(
  result: { readonly synchronize?: number; readonly hasDefaults?: boolean; readonly reset?: boolean } = {},
  overrideApi?: MenuCatalogApi,
): Promise<Harness> {
  const calls = {
    synchronize: [] as MenuCatalog[],
    hasDefaults: [] as number[],
    reset: [] as number[],
  }
  const api: MenuCatalogApi = overrideApi ?? {
    async synchronize(catalog) {
      calls.synchronize.push(catalog)
      return result.synchronize ?? 0
    },
    async hasDefaults(menuId) {
      calls.hasDefaults.push(menuId)
      return result.hasDefaults ?? false
    },
    async reset(menuId) {
      calls.reset.push(menuId)
      return result.reset ?? false
    },
  }

  const root = new Context()
  root.baseUrl = import.meta.url
  // `platform-http` 的 `inject = ['db']`：装配一个只有 `isReady` 的占位服务即可
  // （`assertDatabaseReady` 只读这个 getter，内部调用不监听所以根本不会触发）。
  await root.plugin({
    name: 'test/db',
    provide: 'db',
    apply(ctx) {
      ctx.provide('db', { isReady: true })
    },
  })
  const fiber = await root.plugin(httpPlugin, httpPlugin.Config.parse({
    endpoint: '/trpc',
    hostname: '127.0.0.1',
    requireDatabaseReady: true,
    exposeStack: false,
  }))
  const http = root.http
  http.useContext('test/auth', (request) => {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (token === SUPER_ADMIN_TOKEN) {
      return {
        principal: principal({ userId: 1, roles: ['super_admin'] }),
        visitTenantId: 2002,
        accessToken: token,
      }
    }
    if (token === VIEWER_TOKEN) {
      return {
        principal: principal({ userId: 2, roles: ['viewer'] }),
        visitTenantId: 2002,
        accessToken: token,
      }
    }
    return { principal: null, visitTenantId: 2002, accessToken: null }
  })
  http.add('menu', createMenuRouter(http, { catalog: api }))

  return {
    calls,
    async call({ procedure, type, input, token }) {
      const headers = new Headers({ 'content-type': 'application/json' })
      if (token !== undefined && token !== null) {
        headers.set('authorization', `Bearer ${token}`)
      }
      const url = new URL(`http://trpc.test/trpc/${procedure}`)
      if (input !== undefined) {
        url.searchParams.set('input', JSON.stringify(input))
      }
      // `url.toString()` 而不是直接传 `URL`：本包 `tsconfig.json` 的 `lib` 只有 `ESNext`
      // （后端半边不该加载 DOM 全局），那种配置下 `Request` 的 `requestInfo` 不含 `URL`。
      const request = new Request(url.toString(), {
        method: type === 'query' ? 'GET' : 'POST',
        headers,
        ...(type === 'mutation' && input !== undefined ? { body: JSON.stringify(input) } : {}),
      })
      const response = await http.handleRequest(request)
      const text = await response.text()
      const body = text.length === 0 ? null : JSON.parse(text) as {
        result?: { data?: unknown }
        error?: { message?: string; data?: { code?: string } }
      }
      if (body === null) {
        throw new Error(`tRPC ${procedure} 无响应体（HTTP ${response.status}）`)
      }
      if (body.error !== undefined) {
        throw Object.assign(new Error(body.error.message ?? 'tRPC 调用失败'), {
          code: body.error.data?.code,
          httpStatus: response.status,
        })
      }
      return body.result?.data
    },
    async close() {
      await fiber.dispose()
    },
  }
}

/** 断言一次调用被 tRPC 归一到指定错误码。 */
async function expectTrpcError(
  run: () => Promise<unknown>,
  code: string,
  message?: string,
): Promise<void> {
  let caught: unknown
  try {
    await run()
  } catch (error) {
    caught = error
  }
  expect((caught as { readonly code?: string } | undefined)?.code).toBe(code)
  if (message !== undefined) {
    expect((caught as Error).message).toBe(message)
  }
}

describe('菜单目录 tRPC 过程', () => {
  test('synchronize 是 mutation，返回本次声明条数', async () => {
    const harness = await startHarness({ synchronize: 3 })
    try {
      const payload = catalogOf([declaration()])
      expect(await harness.call({
        procedure: 'menu.synchronize',
        type: 'mutation',
        input: payload,
        token: SUPER_ADMIN_TOKEN,
      })).toBe(3)
      expect(harness.calls.synchronize).toEqual([payload])
      // 标成 query 会让 tRPC 的批处理/缓存把它当成可重放请求，而它写库。
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.synchronize',
          type: 'query',
          input: payload,
          token: SUPER_ADMIN_TOKEN,
        }),
        'METHOD_NOT_SUPPORTED',
      )
    } finally {
      await harness.close()
    }
  })

  test('hasDefaults 是 query、reset 是 mutation，编号走字符串', async () => {
    const harness = await startHarness({ hasDefaults: true, reset: true })
    try {
      expect(await harness.call({
        procedure: 'menu.hasDefaults',
        type: 'query',
        input: { id: '9000000000021' },
        token: SUPER_ADMIN_TOKEN,
      })).toBe(true)
      expect(await harness.call({
        procedure: 'menu.reset',
        type: 'mutation',
        input: { id: '-197273741314416' },
        token: SUPER_ADMIN_TOKEN,
      })).toBe(true)
      // BIGINT 主键按字符串传，越过 2^53 的精度地雷；服务端解析成安全整数。
      expect(harness.calls.hasDefaults).toEqual([9_000_000_000_021])
      expect(harness.calls.reset).toEqual([-197_273_741_314_416])
    } finally {
      await harness.close()
    }
  })

  test('非平台管理员三个过程都回 FORBIDDEN 且不碰业务', async () => {
    const harness = await startHarness()
    try {
      for (const [procedure, type] of [
        ['menu.synchronize', 'mutation'],
        ['menu.hasDefaults', 'query'],
        ['menu.reset', 'mutation'],
      ] as const) {
        const input = procedure === 'menu.synchronize' ? catalogOf([declaration()]) : { id: '17' }
        await expectTrpcError(
          () => harness.call({ procedure, type, input, token: VIEWER_TOKEN }),
          'FORBIDDEN',
          '只有平台管理员可以安装菜单声明',
        )
      }
      expect(harness.calls.synchronize).toEqual([])
      expect(harness.calls.hasDefaults).toEqual([])
      expect(harness.calls.reset).toEqual([])
    } finally {
      await harness.close()
    }
  })

  test('匿名调用回 UNAUTHORIZED', async () => {
    const harness = await startHarness()
    try {
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.synchronize', type: 'mutation', input: catalogOf([declaration()]),
        }),
        'UNAUTHORIZED',
        '未登录',
      )
    } finally {
      await harness.close()
    }
  })

  test('编号不是字符串时被 zod 拦成 BAD_REQUEST', async () => {
    const harness = await startHarness()
    try {
      // JSON number 在 2^53 以上会丢精度，而菜单 id 会进 URL 与 `el-tree` 的 node-key。
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.hasDefaults', type: 'query', input: { id: 17 }, token: SUPER_ADMIN_TOKEN,
        }),
        'BAD_REQUEST',
      )
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.hasDefaults', type: 'query', input: {}, token: SUPER_ADMIN_TOKEN,
        }),
        'BAD_REQUEST',
      )
    } finally {
      await harness.close()
    }
  })

  test('声明缺字段回 BAD_REQUEST；多出的未知键被剥掉而不是写进 defaults', async () => {
    const harness = await startHarness()
    try {
      const { icon: _omitted, ...missingIcon } = declaration()
      // 缺字段必须拒：放过它会变成 `undefined`，再被 `String(undefined)` 写进 defaults JSON。
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.synchronize',
          type: 'mutation',
          input: catalogOf([missingIcon as unknown as MenuDeclaration]),
          token: SUPER_ADMIN_TOKEN,
        }),
        'BAD_REQUEST',
      )
      expect(harness.calls.synchronize).toEqual([])

      // 多出的键（前端未来可能加的 `metaVersion`）被 zod 剥掉：**不是** 400，也**不会**
      // 落进 defaults —— 后者才是要害，它下次同步会被当成「人工覆盖」，
      // 一次前端升级就能让全站显隐错乱。`.passthrough()` 会让这件事发生。
      expect(await harness.call({
        procedure: 'menu.synchronize',
        type: 'mutation',
        input: catalogOf([{ ...declaration(), metaVersion: 2 } as unknown as MenuDeclaration]),
        token: SUPER_ADMIN_TOKEN,
      })).toBe(0)
      const received = harness.calls.synchronize[0]?.menus[0]
      expect(received).toEqual(declaration())
      expect(Object.keys(received ?? {})).not.toContain('metaVersion')
    } finally {
      await harness.close()
    }
  })

  test('int32 越界被 zod 拦住（Kotlin 侧是 NumberFormatException → 400）', async () => {
    const harness = await startHarness()
    try {
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.synchronize',
          type: 'mutation',
          input: catalogOf([declaration({ sort: 2_147_483_648 })]),
          token: SUPER_ADMIN_TOKEN,
        }),
        'BAD_REQUEST',
      )
      expect(harness.calls.synchronize).toEqual([])
    } finally {
      await harness.close()
    }
  })

  test('服务层抛的平台错误经 guard 归一成 BAD_REQUEST，而不是降级成 500', async () => {
    // 这条守住 `platform-http` 的 `get procedure()` 那个预置 guard：
    // 少了它，`platformError('validation', …)` 会变成 500
    // —— 状态码错了、文案对了，是最难排查的一种组合。
    const failing: MenuCatalogApi = {
      async synchronize() {
        throw platformError('validation', '菜单目录过大')
      },
      async hasDefaults() {
        return false
      },
      async reset() {
        return false
      },
    }
    const harness = await startHarness({}, failing)
    try {
      await expectTrpcError(
        () => harness.call({
          procedure: 'menu.synchronize',
          type: 'mutation',
          input: catalogOf([declaration()]),
          token: SUPER_ADMIN_TOKEN,
        }),
        'BAD_REQUEST',
        '菜单目录过大',
      )
    } finally {
      await harness.close()
    }
  })
})
