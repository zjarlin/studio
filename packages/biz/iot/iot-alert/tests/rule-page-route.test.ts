/**
 * `/iot/general-rule-engine/page` 的分页入口契约。
 *
 * 冻结 Kotlin `RuleEngineController` 对 `status` 先 trim、再按枚举名解析，
 * 非法值抛 `ValidationException("规则状态不合法")`；空串等同于未传。
 * 分页范围由 `RuleEngineStore.pageDefinitions()` 校验（页号 `1..100000`、
 * 页大小 `1..100`），越界报「分页参数无效」，不能静默钳制。
 *
 * 这一层不碰数据库：`RuleEngineService` 用记录桩替换，断言控制器把哪些
 * 参数以什么形状交给服务，以及解析失败时抛哪一类错误。真实 SQL 与排序
 * 行为由 `rule-page-store.test.ts` 在 SQLite 上覆盖。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext, type PlatformErrorKind } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import type { HttpPlugin } from '@zjarlin/platform-http/backend'
import { RuleEngineController } from '../backend/controller/rule-engine-controller.ts'
import type { RuleEngineService } from '../backend/service/rule-engine-service.ts'

// 租户在运行时契约里统一是十进制字符串，19 位编号不得经 number 中转。
const AUTHORIZED: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

interface PageInput {
  readonly pageNo: number
  readonly pageSize: number
  readonly keyword?: string
  readonly status?: string
  readonly tenantId?: string | null
}

function recording() {
  const calls: PageInput[] = []
  const service = {
    async page(input: PageInput) {
      calls.push(input)
      return { list: [], total: 0 }
    },
  } as unknown as RuleEngineService
  const app = new RuleEngineController(service).routeApp
  return { calls, app }
}

async function call(
  app: HttpPlugin<HttpContext>,
  path: string,
  query?: string,
): Promise<unknown> {
  const url = `http://route.test${path}${query === undefined ? '' : `?${query}`}`
  const request = new Request(url, { method: 'GET' })
  return app.handle({
    request,
    path,
    query: new URL(url).searchParams,
    context: AUTHORIZED,
  })
}

async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind?: PlatformErrorKind }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

describe('/iot/general-rule-engine/page 的 status 解析', () => {
  test('合法枚举原样透传，空串按未传处理', async () => {
    const { app, calls } = recording()
    await call(app, '/iot/general-rule-engine/page', 'pageNo=2&pageSize=50&status=PUBLISHED')
    await call(app, '/iot/general-rule-engine/page', 'pageNo=1&pageSize=10&status=')
    expect(calls[0]?.status).toBe('PUBLISHED')
    expect(calls[1]?.status).toBeUndefined()
  })

  test('枚举名两端空白在 trim 后仍被接受', async () => {
    const { app, calls } = recording()
    await call(app, '/iot/general-rule-engine/page', 'pageNo=1&pageSize=10&status=%20DISABLED%20')
    expect(calls[0]?.status).toBe('DISABLED')
  })

  test('非法枚举报「规则状态不合法」，不落到 SQL 求值', async () => {
    const { app, calls } = recording()
    await expectValidation(
      call(app, '/iot/general-rule-engine/page', 'pageNo=1&pageSize=10&status=published'),
      '规则状态不合法',
    )
    await expectValidation(
      call(app, '/iot/general-rule-engine/page', 'pageNo=1&pageSize=10&status=DELETED'),
      '规则状态不合法',
    )
    expect(calls).toHaveLength(0)
  })
})

describe('/iot/general-rule-engine/page 的分页参数透传', () => {
  test('未传分页参数时按 1 / 10 交给服务', async () => {
    const { app, calls } = recording()
    await call(app, '/iot/general-rule-engine/page')
    expect(calls[0]?.pageNo).toBe(1)
    expect(calls[0]?.pageSize).toBe(10)
  })

  test('显式参数原样传递，控制器不自行钳制', async () => {
    const { app, calls } = recording()
    await call(app, '/iot/general-rule-engine/page', 'pageNo=100000&pageSize=100')
    expect(calls[0]?.pageNo).toBe(100000)
    expect(calls[0]?.pageSize).toBe(100)
  })

  test('超过 int32 的页号在控制器层就被拒绝', async () => {
    const { app } = recording()
    await expectValidation(
      call(app, '/iot/general-rule-engine/page', 'pageNo=2147483648&pageSize=10'),
      '请求参数 pageNo 格式错误',
    )
  })
})

describe('/iot/general-rule-engine 的端点表', () => {
  test('未声明的子路径仍是 NOT_HANDLED', async () => {
    const { app } = recording()
    expect(await call(app, '/iot/general-rule-engine/missing')).toBe(NOT_HANDLED)
  })
})
