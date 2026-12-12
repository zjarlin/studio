/**
 * 契约操作路由的 **`content-type` 接线**：头是不是真的从请求传到了
 * `receiveOperationBody()`。
 *
 * ## 这条用例为什么单独一份
 *
 * `receiveOperationBody()` 自己的判据（35 种拼法）由
 * `system-api/tests/contract-operations.test.ts` 守。但那一份**直接调函数**，
 * 绕过了路由 —— 于是「控制器忘了把头传进去」这种装配缺陷它抓不到，而症状是
 * 所有 POST 契约操作 400（`request.headers.get('content-type')` 拿到 `null`）。
 *
 * 实测过这个形态：把 `receiveOperationBody(rawBody, request.headers.get(...))`
 * 改回 `receiveOperationBody(rawBody)`，`application/json` 一起被拒。
 *
 * ## 不需要库
 *
 * 三条依赖都能用替身顶掉：`bindContractCatalog()` 喂一份只有一条操作的快照、
 * `registerContractOperation()` 注册一个记账内核、`GRM_DB` 给一个不会被碰的对象
 * （内核在参数校验阶段就抛出，走不到库）。
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  registerContractOperation,
  type ContractOperationDb,
  type ContractOperationSpec,
} from '@zjarlin/system-api/backend'
import { ContractOperationController } from '../backend/controller/contract-operation-controller.ts'
import { bindContractCatalog } from '../backend/contract-snapshot.ts'

/** 一条只有 `process` 的操作声明（路径照 `CONTRACT:iotFaultAlarmOperation` 抄）。 */
const OPERATION: ContractOperationSpec = {
  contractKey: 'CONTRACT:contentTypeProbe',
  operationCode: 'process',
  path: '/iot/fault-alarm/process',
  method: 'POST',
  name: '处理故障告警',
  description: null,
  transport: 'HTTP',
  implementation: 'EXISTING_REST',
  authenticated: true,
  parameters: [],
  requestBody: { required: true, contentType: 'application/json' },
}

/** 已登录的管理员。鉴权在 handler 的第一行，必须先过。 */
const ADMIN: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

/**
 * 每条用例结束后解绑，否则下一条会读到上一份快照。
 *
 * 内核注册表（`registerContractOperation`）是**进程级**的、且**拒绝重复注册**
 * （那是防「两个包声称实现同一条操作」的装配纪律），所以内核只在模块求值期注册一次。
 */
let unbind: (() => void) | undefined
afterEach(() => {
  unbind?.()
  unbind = undefined
})

/** 内核被调了几次。校验失败的请求一次都不该走到它。 */
const CALLS = { count: 0 }
registerContractOperation(OPERATION.contractKey, OPERATION.operationCode, async (_db, _context, body) => {
  CALLS.count += 1
  return { received: body['probe'] ?? null }
})

function build(): {
  readonly app: { handle(input: {
    readonly request: Request
    readonly path: string
    readonly query: URLSearchParams
    readonly context: HttpContext
  }): Promise<unknown> }
  readonly calls: { count: number }
} {
  // 计数在每个用例开始时归零：注册只做一次，但被调次数是**逐条**的判据。
  CALLS.count = 0
  unbind = bindContractCatalog({
    catalog: new Map(),
    descriptors: [],
    skipped: [],
    operations: [OPERATION],
  } as never)
  const controller = new ContractOperationController(
    { operations: [OPERATION] } as never,
    // 库端口：这两条用例在参数阶段就抛出，走不到它。
    {} as ContractOperationDb as never,
  )
  const app = controller.routeApps[0]!
  return { app: app as never, calls: CALLS }
}

/**
 * 打一条 POST，回 `{payload}` 或 `{error}`。
 *
 * `HttpPlugin.handle()` 抛的是**原始错误**（信封由适配器套，见 `route-app.ts`），
 * 所以这里分两支接住 —— 断言「被拒」看 `error.message`，断言「放行」看 `payload`。
 */
async function post(
  app: { handle(input: {
    readonly request: Request
    readonly path: string
    readonly query: URLSearchParams
    readonly context: HttpContext
  }): Promise<unknown> },
  contentType: string | null,
  body = '{"probe":1}',
): Promise<{ readonly payload?: unknown; readonly error?: string }> {
  const headers: Record<string, string> = {}
  if (contentType !== null) headers['content-type'] = contentType
  const request = new Request('http://route.test/iot/fault-alarm/process', { method: 'POST', headers, body })
  try {
    const payload = await app.handle({
      request,
      path: '/iot/fault-alarm/process',
      query: new URLSearchParams(),
      context: ADMIN,
    })
    return { payload }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

describe('契约操作路由：`content-type` 从请求传到 receiveOperationBody', () => {
  test('`application/json` 放行，内核真的被调到', async () => {
    const { app, calls } = build()
    const { payload, error } = await post(app, 'application/json')
    expect(error).toBeUndefined()
    expect(payload).toEqual({ received: 1 })
    expect(calls.count).toBe(1)
  })

  test('`text/plain` 是 body shape 400，且内核一次都没被调', async () => {
    const { app, calls } = build()
    const { payload, error } = await post(app, 'text/plain')
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(payload).toBeUndefined()
    expect(calls.count).toBe(0)
  })

  test('没有 `content-type` 头同样是 400', async () => {
    const { app, calls } = build()
    const { error } = await post(app, null)
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(calls.count).toBe(0)
  })

  test('大小写与参数不影响判定（头是按字符串读的，归一在解析器里）', async () => {
    const { app, calls } = build()
    const { payload, error } = await post(app, 'APPLICATION/JSON; charset=UTF-8')
    expect(error).toBeUndefined()
    expect(payload).toEqual({ received: 1 })
    expect(calls.count).toBe(1)
  })
})
