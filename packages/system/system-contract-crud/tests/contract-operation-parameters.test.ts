/**
 * 契约操作路由的**参数绑定**：query / path / header 与「无请求体」分支。
 *
 * ## 这条用例为什么必须有
 *
 * `ContractOperationSpec` 此前只投影了 `path` / `method` / `name`，把契约里的
 * `parameters` 与 `requestBody` 丢在一边。那份投影足以注册路由，却不足以**调用**
 * 路由：
 *
 * | 端点 | 契约 | 丢字段的后果 |
 * | --- | --- | --- |
 * | `PUT /ai/power/fault-prediction/process?id=` | `id` 在 query，体必填 | 内核读不到 `id`，回 400 |
 * | `PUT /ai/power/fault-prediction/start-processing?id=` | `id` 在 query，**没有体** | 空体被 `receiveOperationBody()` 拒成 400 |
 *
 * 两条在冻结的 Kotlin 上都是 200。`contract-operation-content-type.test.ts` 只
 * 覆盖了「头有没有传到解析器」，抓不到这两条 —— 它用的是 POST + 体必填的探针。
 *
 * ## 不需要库
 *
 * 三条依赖都用替身：`bindContractCatalog()` 喂一份操作快照、`registerContractOperation()`
 * 注册记账内核、`GRM_DB` 给一个不会被碰的对象（内核在参数校验阶段不读库）。
 *
 * ## 断言的是**内核实际收到什么**
 *
 * 只断言 200 不够：`id` 绑定错了（比如把整串 `" 1 "` 原样塞进去）也能 200。
 * 所以每条用例都读 `CALLS.body`，把合并后的入参逐键钉住。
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

/** 已登录的管理员。鉴权在 handler 的第一行，必须先过。 */
const ADMIN: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

const PROCESS: ContractOperationSpec = {
  contractKey: 'CONTRACT:parameterProbe',
  operationCode: 'process',
  path: '/ai/power/fault-prediction/process',
  method: 'PUT',
  name: '完成故障预警处理',
  description: null,
  transport: 'HTTP',
  implementation: 'GENERATED',
  authenticated: true,
  parameters: [{ name: 'id', location: 'QUERY', required: true, type: 'integer' }],
  requestBody: { required: true, contentType: 'application/json' },
}

const START: ContractOperationSpec = {
  ...PROCESS,
  operationCode: 'startProcessing',
  path: '/ai/power/fault-prediction/start-processing',
  name: '开始处理故障预警',
  requestBody: null,
}

const PATH_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:pathParameterProbe',
  operationCode: 'pathParameter',
  path: '/probe/content/{id}',
  method: 'GET',
  parameters: [{ name: 'id', location: 'PATH', required: true, type: 'integer', format: 'int64' }],
}

const INT32_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:int32ParameterProbe',
  operationCode: 'int32Parameter',
  path: '/probe/int32',
  method: 'GET',
  parameters: [{ name: 'pageNo', location: 'QUERY', required: true, type: 'integer', format: 'int32' }],
}

const INT64_ARRAY_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:arrayParameterProbe',
  operationCode: 'arrayParameter',
  path: '/probe/array',
  method: 'GET',
  parameters: [{
    name: 'ids',
    location: 'QUERY',
    required: true,
    type: 'array',
    itemsType: 'integer',
    itemsFormat: 'int64',
  }],
}

const DOUBLE_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:doubleParameterProbe',
  operationCode: 'doubleParameter',
  path: '/probe/double',
  method: 'GET',
  parameters: [{ name: 'value', location: 'QUERY', required: true, type: 'number', format: 'double' }],
}

/** 每轮用例重建：注册表是进程级单例，但被调记录要逐条清空。 */
const CALLS: { bodies: Readonly<Record<string, unknown>>[] } = { bodies: [] }
let unbind: (() => void) | undefined

registerContractOperation(PROCESS.contractKey, PROCESS.operationCode, async (_db, _context, body) => {
  CALLS.bodies.push(body)
  return true
})
registerContractOperation(START.contractKey, START.operationCode, async (_db, _context, body) => {
  CALLS.bodies.push(body)
  return true
})
for (const operation of [PATH_PARAMETER, INT32_PARAMETER, INT64_ARRAY_PARAMETER, DOUBLE_PARAMETER]) {
  registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
    CALLS.bodies.push(body)
    return true
  })
}

afterEach(() => {
  unbind?.()
  unbind = undefined
  CALLS.bodies = []
})

interface ProbeApp {
  handle(input: {
    readonly request: Request
    readonly path: string
    readonly query: URLSearchParams
    readonly context: HttpContext
  }): Promise<unknown>
}

/** 只装一条操作，返回它的 RouteApp（每个 operation 一个基址）。 */
function build(operation: ContractOperationSpec): ProbeApp {
  unbind = bindContractCatalog({
    catalog: new Map(),
    descriptors: [],
    skipped: [],
    operations: [operation],
  } as never)
  const controller = new ContractOperationController(
    { operations: [operation] } as never,
    {} as ContractOperationDb as never,
  )
  const app = controller.routeApps[0]
  if (app === undefined) throw new Error(`操作 ${operation.operationCode} 没有装配出 RouteApp`)
  return app as never
}

/**
 * 发一条请求，回 `{payload}` 或 `{error}`。
 *
 * `RouteApp.handle()` 抛的是原始错误（信封由适配器套），所以分两支接住。
 * `query` 从 URL 里重算：路由层用的是 `request.url`，夹具里另给一份会掩盖
 * 「URL 与 query 参数不一致」这种装配缺陷。
 */
async function call(
  app: ProbeApp,
  pathWithQuery: string,
  init: { readonly method: string; readonly headers?: Record<string, string>; readonly body?: string },
): Promise<{ readonly payload?: unknown; readonly error?: string }> {
  const separator = pathWithQuery.indexOf('?')
  const path = separator < 0 ? pathWithQuery : pathWithQuery.slice(0, separator)
  const search = separator < 0 ? '' : pathWithQuery.slice(separator)
  // 适配器交给 RouteApp 的 `path` 是**去掉 query** 的那一段，`query` 单独一份。
  // 夹具里若把整串塞进 `path`，Elysia 会把查询串再拼一次（`?id=21?id=21`）——
  // 那是夹具形状错，不是路由缺陷。
  const request = new Request(`http://route.test${pathWithQuery}`, {
    method: init.method,
    ...(init.headers === undefined ? {} : { headers: init.headers }),
    ...(init.body === undefined ? {} : { body: init.body }),
  })
  try {
    const payload = await app.handle({
      request,
      path,
      query: new URLSearchParams(search),
      context: ADMIN,
    })
    return { payload }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

const JSON_HEADERS = { 'content-type': 'application/json' }

describe('query 参数按契约绑定并合入内核入参', () => {
  test('`process?id=21` 带 JSON 体：内核收到 body 与 id 的合并结果', async () => {
    const app = build(PROCESS)
    const { payload, error } = await call(app, '/ai/power/fault-prediction/process?id=21', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"processDescription":"现场复核完成"}',
    })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ processDescription: '现场复核完成', id: '21' }])
  })

  test('19 位 query 编号不经 number 中转', async () => {
    const app = build(PROCESS)
    const id = '2126811930165989376'
    const { error } = await call(app, `/ai/power/fault-prediction/process?id=${id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"processDescription":"x"}',
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies[0]?.['id']).toBe(id)
  })

  test('`start-processing?id=21` **不带请求体**：200，内核收到 `{id}`', async () => {
    const app = build(START)
    const { payload, error } = await call(app, '/ai/power/fault-prediction/start-processing?id=21', {
      method: 'PUT',
    })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ id: '21' }])
  })

  test('`start-processing` 带无关 JSON 体也不报错（契约没有请求体）', async () => {
    const app = build(START)
    const { payload, error } = await call(app, '/ai/power/fault-prediction/start-processing?id=21', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"ignored":true}',
    })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ id: '21' }])
  })

  test('缺 `id` 是 `请求参数 id 不能为空`，内核一次都没被调', async () => {
    const app = build(START)
    const { error } = await call(app, '/ai/power/fault-prediction/start-processing', {
      method: 'PUT',
    })
    expect(error).toBe('请求参数 id 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('参数先于请求体绑定：缺 id 且缺必填体时先报参数错误', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process', { method: 'PUT' })
    expect(error).toBe('请求参数 id 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('参数先于请求体绑定：id 非法且缺必填体时先报参数格式错误', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=abc', { method: 'PUT' })
    expect(error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('`?id=` 空串进入整数转换并报格式错误（不是「不能为空」）', async () => {
    const app = build(START)
    const { error } = await call(app, '/ai/power/fault-prediction/start-processing?id=', {
      method: 'PUT',
    })
    expect(error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('纯空白 / 带空白的整数不做 trim，Kotlin 同样报格式错误', async () => {
    const app = build(START)
    const blank = await call(app, '/ai/power/fault-prediction/start-processing?id=%20', { method: 'PUT' })
    expect(blank.error).toBe('请求参数 id 格式错误')
    const padded = await call(app, '/ai/power/fault-prediction/start-processing?id=%201%20', { method: 'PUT' })
    expect(padded.error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('非整数是 `请求参数 id 格式错误`', async () => {
    const app = build(START)
    const { error } = await call(app, '/ai/power/fault-prediction/start-processing?id=abc', {
      method: 'PUT',
    })
    expect(error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('重复 `id` 是 `请求参数 id 格式错误`（Ktor 的委托抛出）', async () => {
    const app = build(START)
    const { error } = await call(app, '/ai/power/fault-prediction/start-processing?id=1&id=2', {
      method: 'PUT',
    })
    expect(error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('query 参数覆盖请求体里的同名键', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=21', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"processDescription":"x","id":999}',
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies[0]).toEqual({ processDescription: 'x', id: '21' })
  })
})

describe('PATH、format 与数组元素按契约绑定', () => {
  test('`{id}` 注册为路径参数，并从请求 URL 取回十进制字符串', async () => {
    const app = build(PATH_PARAMETER)
    const id = '2126811930165989376'
    const { payload, error } = await call(app, `/probe/content/${id}`, { method: 'GET' })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ id }])
  })

  test('PATH 参数会做百分号解码', async () => {
    const operation: ContractOperationSpec = {
      ...PATH_PARAMETER,
      contractKey: 'CONTRACT:StringPathParameterProbe',
      operationCode: 'stringPathParameter',
      parameters: [{ name: 'id', location: 'PATH', required: true, type: 'string' }],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(operation)
    const { error } = await call(app, '/probe/content/a%20b', { method: 'GET' })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ id: 'a b' }])
  })

  test('`int32` 按 32 位判边界，合法值以内核可用的数字返回', async () => {
    const app = build(INT32_PARAMETER)
    const ok = await call(app, '/probe/int32?pageNo=2147483647', { method: 'GET' })
    expect(ok.error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ pageNo: 2147483647 }])

    const overflow = await call(app, '/probe/int32?pageNo=2147483648', { method: 'GET' })
    expect(overflow.error).toBe('请求参数 pageNo 格式错误')
  })

  test('重复 query 数组按元素 `items` 转成 int64 十进制字符串', async () => {
    const app = build(INT64_ARRAY_PARAMETER)
    const { error } = await call(app, '/probe/array?ids=3&ids=2126811930165989376', { method: 'GET' })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ ids: ['3', '2126811930165989376'] }])
  })

  test('数组元素保持 Ktor 的逐项转换：空元素失败，非数字失败', async () => {
    const app = build(INT64_ARRAY_PARAMETER)
    const empty = await call(app, '/probe/array?ids=3&ids=', { method: 'GET' })
    expect(empty.error).toBe('请求参数 ids 格式错误')
    const bad = await call(app, '/probe/array?ids=abc', { method: 'GET' })
    expect(bad.error).toBe('请求参数 ids 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('`number/double` 复用 Java 浮点语法，含十六进制与特殊值', async () => {
    const app = build(DOUBLE_PARAMETER)
    const hex = await call(app, '/probe/double?value=0x1p3', { method: 'GET' })
    expect(hex.error).toBeUndefined()
    const infinity = await call(app, '/probe/double?value=-Infinity', { method: 'GET' })
    expect(infinity.error).toBeUndefined()
    expect(CALLS.bodies).toHaveLength(2)
    expect(CALLS.bodies[0]).toEqual({ value: 8 })
    expect(CALLS.bodies[1]?.['value']).toBe(Number.NEGATIVE_INFINITY)

    const empty = await call(app, '/probe/double?value=', { method: 'GET' })
    expect(empty.error).toBe('请求参数 value 格式错误')
  })
})

describe('请求体是否读取由契约的 requestBody 决定', () => {
  test('必填体的操作缺体 → body shape 400，内核不调', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=21', { method: 'PUT' })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('必填体的操作带非 JSON 头 → body shape 400', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=21', {
      method: 'PUT',
      headers: { 'content-type': 'text/plain' },
      body: '{"processDescription":"x"}',
    })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('可选体：空体给 `{}`，非空仍必须是 JSON 对象', async () => {
    const optional: ContractOperationSpec = {
      ...PROCESS,
      contractKey: 'CONTRACT:optionalBodyProbe',
      operationCode: 'optional',
      requestBody: { required: false, contentType: 'application/json' },
    }
    registerContractOperation(optional.contractKey, optional.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(optional)
    const empty = await call(app, '/ai/power/fault-prediction/process?id=1', { method: 'PUT' })
    expect(empty.error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ id: '1' }])

    const invalid = await call(app, '/ai/power/fault-prediction/process?id=1', {
      method: 'PUT',
      headers: { 'content-type': 'text/plain' },
      body: 'plain',
    })
    expect(invalid.error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toHaveLength(1)
  })
})
