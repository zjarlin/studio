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

const DTO_TYPE_REF_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:dtoTypeRefParameterProbe',
  operationCode: 'dtoTypeRefParameter',
  path: '/probe/dto-type-ref',
  method: 'GET',
  parameters: [{
    name: 'value',
    location: 'QUERY',
    required: true,
    type: 'string',
    typeRef: { modelCode: null, dtoCode: 'probeInput' },
  }],
}

const KOTLIN_TYPE_PARAMETER: ContractOperationSpec = {
  ...START,
  contractKey: 'CONTRACT:kotlinTypeParameterProbe',
  operationCode: 'kotlinTypeParameter',
  path: '/probe/kotlin-type',
  method: 'GET',
  parameters: [{
    name: 'id',
    location: 'QUERY',
    required: true,
    type: 'integer',
    kotlinType: { qualifiedName: 'kotlin.Long', nullable: false, arguments: [] },
  }],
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
for (const operation of [
  PATH_PARAMETER,
  INT32_PARAMETER,
  INT64_ARRAY_PARAMETER,
  DOUBLE_PARAMETER,
  DTO_TYPE_REF_PARAMETER,
  KOTLIN_TYPE_PARAMETER,
]) {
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

/** 只装一条操作，返回它的 HttpPlugin（每个 operation 一个基址）。 */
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
  if (app === undefined) throw new Error(`操作 ${operation.operationCode} 没有装配出 HttpPlugin`)
  return app as never
}

/**
 * 发一条请求，回 `{payload}` 或 `{error}`。
 *
 * `HttpPlugin.handle()` 抛的是原始错误（信封由适配器套），所以分两支接住。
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
  // 适配器交给 HttpPlugin 的 `path` 是**去掉 query** 的那一段，`query` 单独一份。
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

  /**
   * 报错顺序：Ktor 委托是惰性的，`receive` 先于委托取值。
   *
   * 本地 Ktor 3.5.1 探针（`/tmp/ktor-cookie-probe` 的 `DelegateOrderTest`）：
   * `val id: Long by call.queryParameters` + `call.receive<Body>()` 的写法在
   * 「缺 id 且缺体」时回 `CannotTransformContentToTypeException`，即请求体错误先发生。
   */
  test('缺 id 且缺必填体：先报请求体错误（委托参数在 receive 之后才求值）', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process', { method: 'PUT' })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('id 非法且缺必填体：同样先报请求体错误', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=abc', { method: 'PUT' })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('缺 id + 合法体：报 `请求参数 id 不能为空`', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"processDescription":"x"}',
    })
    expect(error).toBe('请求参数 id 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('id 非法 + 合法体：报 `请求参数 id 格式错误`', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=abc', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{"processDescription":"x"}',
    })
    expect(error).toBe('请求参数 id 格式错误')
    expect(CALLS.bodies).toEqual([])
  })

  test('id 合法 + 体内容非法：请求体错误（委托在体之后求值）', async () => {
    const app = build(PROCESS)
    const { error } = await call(app, '/ai/power/fault-prediction/process?id=21', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '{bad',
    })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('可选委托参数缺键不报错，也不进入内核入参', async () => {
    const operation: ContractOperationSpec = {
      ...START,
      contractKey: 'CONTRACT:optionalDelegateProbe',
      operationCode: 'optionalDelegate',
      path: '/probe/optional-delegate',
      method: 'GET',
      parameters: [{ name: 'pageNo', location: 'QUERY', required: false, type: 'integer' }],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(operation)
    const absent = await call(app, '/probe/optional-delegate', { method: 'GET' })
    expect(absent.error).toBeUndefined()
    const present = await call(app, '/probe/optional-delegate?pageNo=3', { method: 'GET' })
    expect(present.error).toBeUndefined()
    // 未写 `format: int32` 的 `integer` 按 `int64` 处理，保持十进制字符串。
    expect(CALLS.bodies).toEqual([{}, { pageNo: '3' }])
  })

  test('QUERY 的 string 委托接受空串（`isBlank` 不应用于委托参数）', async () => {
    const operation: ContractOperationSpec = {
      ...START,
      contractKey: 'CONTRACT:stringDelegateProbe',
      operationCode: 'stringDelegate',
      path: '/probe/string-delegate',
      method: 'GET',
      parameters: [{ name: 'q', location: 'QUERY', required: true, type: 'string' }],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(operation)
    const empty = await call(app, '/probe/string-delegate?q=', { method: 'GET' })
    expect(empty.error).toBeUndefined()
    const blank = await call(app, '/probe/string-delegate?q=%20', { method: 'GET' })
    expect(blank.error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ q: '' }, { q: ' ' }])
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

describe('query 走 Ktor 通道：坏百分号与 `+` 与 JVM 同语义', () => {
  test('坏百分号在 query 里是 400（不是静默保留原文）', async () => {
    const operation: ContractOperationSpec = {
      ...START,
      contractKey: 'CONTRACT:queryDecodeProbe',
      operationCode: 'queryDecode',
      path: '/probe/query-decode',
      method: 'GET',
      parameters: [{ name: 'v', location: 'QUERY', required: true, type: 'string' }],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(operation)
    const { error } = await call(app, '/probe/query-decode?v=%zz', { method: 'GET' })
    expect(error).toBe('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(CALLS.bodies).toEqual([])
  })

  test('`+` 在 query 值里解成空格，在键里保持原文', async () => {
    const operation: ContractOperationSpec = {
      ...START,
      contractKey: 'CONTRACT:queryPlusProbe',
      operationCode: 'queryPlus',
      path: '/probe/query-plus',
      method: 'GET',
      parameters: [{ name: 'a b', location: 'QUERY', required: true, type: 'string' }],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    const app = build(operation)
    // 键里的 `+` 不解成空格：要匹配 `a b` 必须写成 `a%20b`
    const decoded = await call(app, '/probe/query-plus?a%20b=x+y', { method: 'GET' })
    expect(decoded.error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ 'a b': 'x y' }])

    CALLS.bodies = []
    const plusKey = await call(app, '/probe/query-plus?a+b=x', { method: 'GET' })
    expect(plusKey.error).toBe('请求参数 a b 不能为空')
    expect(CALLS.bodies).toEqual([])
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

describe('typeRef / kotlinType 非空的参数按普通参数读取', () => {
  test('DTO 引用参数的空串是 `不能为空`，不是委托的字符串空值', async () => {
    const app = build(DTO_TYPE_REF_PARAMETER)
    const { error } = await call(app, '/probe/dto-type-ref?value=', { method: 'GET' })
    expect(error).toBe('请求参数 value 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('DTO 引用参数的正常值仍进入内核', async () => {
    const app = build(DTO_TYPE_REF_PARAMETER)
    const { error } = await call(app, '/probe/dto-type-ref?value=x', { method: 'GET' })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ value: 'x' }])
  })

  test('带 kotlinType 的整数空串是 `不能为空`，不是委托的格式错误', async () => {
    const app = build(KOTLIN_TYPE_PARAMETER)
    const { error } = await call(app, '/probe/kotlin-type?id=', { method: 'GET' })
    expect(error).toBe('请求参数 id 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('带 kotlinType 的整数仍按十进制字符串返回', async () => {
    const app = build(KOTLIN_TYPE_PARAMETER)
    const { error } = await call(app, '/probe/kotlin-type?id=21', { method: 'GET' })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ id: '21' }])
  })
})

describe('COOKIE 参数按 Ktor 的 request.cookies 语义绑定', () => {
  /**
   * 注册表是进程级单例，同一契约键只能注册一次。这里每个用例生成一个序号，
   * 既让键唯一，也不依赖用例执行顺序。
   */
  let cookieSequence = 0
  function buildCookie(parameter: ContractOperationSpec['parameters'][number]): ProbeApp {
    cookieSequence += 1
    const operation: ContractOperationSpec = {
      ...START,
      contractKey: `CONTRACT:cookieProbe${cookieSequence}`,
      operationCode: 'cookie',
      path: '/probe/cookie',
      method: 'GET',
      parameters: [parameter],
    }
    registerContractOperation(operation.contractKey, operation.operationCode, async (_db, _context, body) => {
      CALLS.bodies.push(body)
      return true
    })
    return build(operation)
  }

  test('从 Cookie 头取单值，默认按 Ktor 的 URI_ENCODING 解码', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { payload, error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=a%20b' },
    })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ session: 'a b' }])
  })

  test('`+` 解成空格（decodeURLQueryComponent 的 plusIsSpace），与 PATH 不同', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=a+b' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: 'a b' }])
  })

  test('重复名后者覆盖（HashMap.putAll 逐段覆盖）', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=first; other=x; session=second' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: 'second' }])
  })

  test('名字以 `$` 开头的段被过滤（skipEscaped=true）', async () => {
    const app = buildCookie({ name: 'x-enc', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: '$x-enc=RAW; session=1' },
    })
    expect(error).toBe('请求参数 x-enc 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('名字大小写敏感：`Session` 不等于 `session`', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'Session=upper' },
    })
    expect(error).toBe('请求参数 session 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('引号包裹的值去掉引号后再解码', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session="a;b"' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: 'a;b' }])
  })

  test('必填 cookie 缺失是 `请求参数 session 不能为空`', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', { method: 'GET' })
    expect(error).toBe('请求参数 session 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('可选 cookie 缺失时不进入内核入参', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: false, type: 'string' })
    const { error } = await call(app, '/probe/cookie', { method: 'GET' })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{}])
  })

  test('cookie 的 int64 保持十进制字符串，19 位不经 number 中转', async () => {
    const app = buildCookie({
      name: 'tenant',
      location: 'COOKIE',
      required: true,
      type: 'integer',
      format: 'int64',
    })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'tenant=2126811930165989376' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ tenant: '2126811930165989376' }])
  })

  test('cookie 的数组按单值成组（Ktor lowcodeParameters 的非 QUERY 分支）', async () => {
    const app = buildCookie({
      name: 'ids',
      location: 'COOKIE',
      required: true,
      type: 'array',
      itemsType: 'integer',
      itemsFormat: 'int64',
    })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'ids=3' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ ids: ['3'] }])
  })

  test('cookie 值里的坏百分号按未分类异常上抛（Kotlin 落到 500 分支）', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=%zz' },
    })
    expect(error).toContain('Wrong HEX escape')
    expect(CALLS.bodies).toEqual([])
  })

  test('只解码被请求的那个名字：别的键坏了不影响读取', async () => {
    // Ktor 的 `rawCookies` 只解析，`get(name)` 才解码；实测 `bad=%ZZ; a=ok` 读 `a` 成功。
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=ok; other=%zz' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: 'ok' }])
  })

  test('被请求的名字坏掉才抛：解码失败不外溢到同一条头的其它键', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=%zz; other=ok' },
    })
    expect(error).toContain('Wrong HEX escape')
    expect(CALLS.bodies).toEqual([])
  })

  test('必填 cookie 的空串与纯空白都是 `请求参数 session 不能为空`', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const empty = await call(app, '/probe/cookie', { method: 'GET', headers: { cookie: 'session=' } })
    expect(empty.error).toBe('请求参数 session 不能为空')
    const blank = await call(app, '/probe/cookie', { method: 'GET', headers: { cookie: 'session=%20%20' } })
    expect(blank.error).toBe('请求参数 session 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('必填 cookie 的 U+00A0 不算空白（JDK 的 isWhitespace 排除它）', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { cookie: 'session=%C2%A0' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: '\u00a0' }])
  })

  test('可选 cookie 的空串原样进入内核（只有必填才判 blank）', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: false, type: 'string' })
    const { error } = await call(app, '/probe/cookie', { method: 'GET', headers: { cookie: 'session=' } })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: '' }])
  })

  test('必填整数 cookie 的空串报 `不能为空`（先判 blank 再转类型）', async () => {
    const app = buildCookie({
      name: 'tenant',
      location: 'COOKIE',
      required: true,
      type: 'integer',
      format: 'int64',
    })
    const { error } = await call(app, '/probe/cookie', { method: 'GET', headers: { cookie: 'tenant=' } })
    expect(error).toBe('请求参数 tenant 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('必填 HEADER 的空值同样是 `不能为空`', async () => {
    const app = buildCookie({ name: 'X-Trace', location: 'HEADER', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie', {
      method: 'GET',
      headers: { 'x-trace': '   ' },
    })
    expect(error).toBe('请求参数 X-Trace 不能为空')
    expect(CALLS.bodies).toEqual([])
  })

  test('query 与 cookie 同名时各自来源独立，cookie 不覆盖 query 的读取', async () => {
    const app = buildCookie({ name: 'session', location: 'COOKIE', required: true, type: 'string' })
    const { error } = await call(app, '/probe/cookie?session=query', {
      method: 'GET',
      headers: { cookie: 'session=cookie' },
    })
    expect(error).toBeUndefined()
    expect(CALLS.bodies).toEqual([{ session: 'cookie' }])
  })

  test('没有 COOKIE 参数的操作带坏 cookie 仍 200（JVM 实测）', async () => {
    // 冻结 JVM `GET /iot/fault-alarm/statistics` + `Cookie: session=%zz` 回 200。
    // 这条用例守的是「Cookie 惰性解析」：若在绑参之前无条件建表，这里会变成 500。
    const app = build(START)
    const { payload, error } = await call(app, '/ai/power/fault-prediction/start-processing?id=1', {
      method: 'PUT',
      headers: { cookie: 'session=%zz' },
    })
    expect(error).toBeUndefined()
    expect(payload).toBe(true)
    expect(CALLS.bodies).toEqual([{ id: '1' }])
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
