import { describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED, routeSpecsOf } from '@zjarlin/platform-http/backend'
import { userPreferenceHttpPlugin, type UserPreferenceService } from '../backend/index.ts'
import { callRoute } from './support/route-call.ts'

/**
 * `/system/user/preferences` 的请求体与查询判据。
 *
 * 这两条端点原本是宿主 `backend-ts/src/legacy/preferences.ts` 的手写
 * `LegacyRouteModule`；搬进本包的 `route.ts`（`defineHttpPlugin` → `new Elysia()`）
 * 之后，**协议行为必须逐字不变**。这里守三件最容易在搬家时走样的事：
 *
 * 1. 两条端点都标了 `anonymous: true`：未登录者也能读写（共享 `user_id = '0'`
 *    的默认偏好），所以匿名上下文不会被路由鉴权切面挡掉；
 * 2. `get` 的 `application` 走**查询参数**，`save` 的两个字段走**请求体**；
 * 3. 请求体判据是 `receiveObjectBody`（`request.json()` 那一套）：
 *    空体 / 非对象报 `请求必须是 JSON 对象`，损坏的 JSON 报 `JSON 格式非法`。
 *
 * 落库行为由宿主的 `tests/contracts/preferences.test.ts` 用真 sql.js 证明；
 * 这一份只测协议，所以 Service 是记录实现。
 */
function service() {
  const calls: { load: Array<[HttpContext, string]>; save: Array<[HttpContext, string, unknown]> } = {
    load: [],
    save: [],
  }
  // `as unknown as` 而不是逐个标注参数：判据是「`UserPreferenceService` 的方法被
  // 原样调用」，实现形状无所谓。标注参数会让这条夹具在 service 改签名时
  // 变成编译错误 —— 而那时真正该红的是 `route.ts`，不是这里。
  const stub: UserPreferenceService = {
    async load(context: HttpContext, application: string) {
      calls.load.push([context, application])
      return null
    },
    async save(context: HttpContext, application: string, value: Record<string, unknown>) {
      calls.save.push([context, application, value])
      return true
    },
  } as unknown as UserPreferenceService
  return { stub, calls }
}

const ANONYMOUS: HttpContext = { principal: null, visitTenantId: '2002', accessToken: null }

const SIGNED_IN: HttpContext = {
  principal: principal({ userId: 7, userType: 1, tenantId: '2002', permissions: [], roles: ['operator'] }),
  visitTenantId: '2002',
  accessToken: 'access-token',
}

async function call(
  app: ReturnType<typeof userPreferenceHttpPlugin>,
  path: string,
  init: { method?: string; query?: string; context?: HttpContext; raw?: string } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  return await callRoute(app, {
    method: init.method ?? 'GET',
    path,
    context: init.context ?? SIGNED_IN,
    query: init.query,
    rawBody: init.raw,
    contentType: init.raw === undefined ? null : 'application/json',
  })
}

async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isPlatformError(error)) return error
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}

describe('偏好路由', () => {
  test('路由表就是两条：get 与 update', () => {
    const { stub } = service()
    // `summary` / `tags` 是接口文档元数据（卡片标题与分栏），进 `RouteSpec` 是
    // 预期变化；路径与方法一个字没动，顺序也照旧。
    expect(routeSpecsOf(userPreferenceHttpPlugin(stub))).toEqual([
      {
        method: 'GET',
        path: '/system/user/preferences/get',
        summary: '读取当前用户的偏好设置',
        tags: ['设置中心'],
        anonymous: true,
      },
      {
        method: 'PUT',
        path: '/system/user/preferences/update',
        summary: '保存当前用户的偏好设置',
        tags: ['设置中心'],
        anonymous: true,
      },
    ])
  })

  test('`get` 的 application 走查询参数', async () => {
    const { stub, calls } = service()
    await call(userPreferenceHttpPlugin(stub), '/system/user/preferences/get', {
      query: 'application=catalog-app-admin',
    })
    expect(calls.load).toHaveLength(1)
    expect(calls.load[0]?.[1]).toBe('catalog-app-admin')
  })

  /**
   * 未登录用户没有个人身份，但「默认用户大家都是一样的」：两条端点因此标成
   * 匿名可访问，请求直接进 `UserPreferenceService`，由它落到共享的 `user_id = '0'`。
   */
  test('匿名上下文也能读写偏好（落到共享默认用户）', async () => {
    const { stub, calls } = service()
    const app = userPreferenceHttpPlugin(stub)

    expect(await call(app, '/system/user/preferences/get', {
      query: 'application=catalog-app-admin',
      context: ANONYMOUS,
    })).toBeNull()
    expect(calls.load).toHaveLength(1)
    expect(calls.load[0]?.[0]).toBe(ANONYMOUS)
    expect(calls.load[0]?.[1]).toBe('catalog-app-admin')

    const value = { themeColor: '#123456' }
    expect(await call(app, '/system/user/preferences/update', {
      method: 'PUT',
      context: ANONYMOUS,
      raw: JSON.stringify({ application: 'catalog-app-admin', value }),
    })).toBe(true)
    expect(calls.save).toHaveLength(1)
    expect(calls.save[0]?.[0]).toBe(ANONYMOUS)
    expect(calls.save[0]?.[1]).toBe('catalog-app-admin')
    expect(calls.save[0]?.[2]).toEqual(value)
  })

  test('匿名上下文的坏请求体仍按协议判据拒绝，不触达服务', async () => {
    const { stub, calls } = service()
    const app = userPreferenceHttpPlugin(stub)
    for (const [raw, message] of [
      [undefined, '请求必须是 JSON 对象'],
      ['null', '请求必须是 JSON 对象'],
      ['{"application":', 'JSON 格式非法'],
    ] as const) {
      const error = await rejectionOf(call(app, '/system/user/preferences/update', {
        method: 'PUT',
        context: ANONYMOUS,
        raw,
      }))
      expect({ raw, message: error.message }).toEqual({ raw, message })
    }
    expect(calls.save).toEqual([])
  })

  test('`update` 从请求体取 application 与 value', async () => {
    const { stub, calls } = service()
    const value = { themeColor: '#123456', custom: { 'scada.canvas': { grid: true } } }
    const result = await call(userPreferenceHttpPlugin(stub), '/system/user/preferences/update', {
      method: 'PUT',
      raw: JSON.stringify({ application: 'catalog-app-admin', value }),
    })

    expect(result).toBe(true)
    expect(calls.save).toHaveLength(1)
    expect(calls.save[0]?.[1]).toBe('catalog-app-admin')
    expect(calls.save[0]?.[2]).toEqual(value)
  })

  /**
   * 两个字段的文案是**业务**文案（给页面表单用），与协议层的
   * `JSON 格式非法` / `请求必须是 JSON 对象` 不是一回事。两条都保留，
   * 否则用户填错 `application` 会看到「请求必须是 JSON 对象」这种看不懂的提示。
   */
  test('application 缺失/超长与 value 非对象各报各的业务文案', async () => {
    const { stub } = service()
    const app = userPreferenceHttpPlugin(stub)
    for (const [body, message] of [
      [{ value: {} }, '应用标识不能为空'],
      [{ application: '   ', value: {} }, '应用标识不能为空'],
      [{ application: 'x'.repeat(129), value: {} }, '应用标识不能为空'],
      [{ application: 'ok' }, '设置必须是 JSON 对象'],
      [{ application: 'ok', value: null }, '设置必须是 JSON 对象'],
      [{ application: 'ok', value: [1] }, '设置必须是 JSON 对象'],
      [{ application: 'ok', value: 1 }, '设置必须是 JSON 对象'],
    ] as const) {
      const error = await rejectionOf(call(app, '/system/user/preferences/update', {
        method: 'PUT',
        raw: JSON.stringify(body),
      }))
      expect({ body, message: error.message }).toEqual({ body, message })
    }
  })

  /**
   * 空体那一格的变化是上一轮（`receiveObjectBody`）修出来的，不是这里放宽的。
   *
   * JVM 实测 30 格一致：**不带体 / `""` / `"   "` / `"\n\t"` / 字面量 `null`**
   * 全部回 `400 请求必须是 JSON 对象`，只有「看着像 JSON 但解不开」（`{oops`、
   * 截断、尾随垃圾）才是 `JSON 格式非法`。判据的层级不同：Ktor 的
   * `receive<T>()` 先看**有没有东西可反序列化**（空 → `NoTransformationFound`），
   * 再看**反序列化成不成功**。把两档合成一档会让「少发了一个体」与
   * 「体里少了一个括号」给同一句提示，而这两种错误一个该去查调用方、一个该去查数据。
   */
  test('请求体判据是 receiveObjectBody：空体与非对象各自一句', async () => {
    const { stub } = service()
    const app = userPreferenceHttpPlugin(stub)
    expect((await rejectionOf(call(app, '/system/user/preferences/update', { method: 'PUT' }))).message)
      .toBe('请求必须是 JSON 对象')
    expect((await rejectionOf(call(app, '/system/user/preferences/update', {
      method: 'PUT',
      raw: 'null',
    }))).message).toBe('请求必须是 JSON 对象')
    expect((await rejectionOf(call(app, '/system/user/preferences/update', {
      method: 'PUT',
      raw: '{"application":',
    }))).message).toBe('JSON 格式非法')
  })

  test('未注册的子路径交回 NOT_HANDLED', async () => {
    const { stub } = service()
    for (const path of ['/system/user/preferences/unknown', '/system/user/preferences']) {
      expect({ path, result: await call(userPreferenceHttpPlugin(stub), path) }).toEqual({ path, result: NOT_HANDLED })
    }
  })
})
