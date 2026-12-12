import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import { LEGACY_BODY_SHAPE_ERROR } from '@zjarlin/system-api/backend'
import { type HttpPlugin } from '@zjarlin/platform-http/backend'
import type { FoundationWriteApi, FoundationWriteModelCode } from '../backend/index.ts'
import {
  configHttpPlugin,
  dictDataHttpPlugin,
  dictTypeHttpPlugin,
  type ConfigCondition,
  type ConfigView,
  type DictDataPageQuery,
  type DictDataView,
  type DictTypePageQuery,
  type DictTypeView,
  type FoundationApi,
  type FoundationPage,
  type FoundationPageQuery,
} from '../backend/index.ts'

/**
 * REST 半边的契约：端点命中、别名、参数解析与逐字文案。
 *
 * 这里的 `FoundationApi` 是**记录实现**（不碰库）：要证明的是「协议怎么翻成语义」。
 * 「语义怎么落库」由 `service.test.ts` 在真 sql.js 上证明。分开之后，这一份
 * 在改 SQL 时不必跟着变，也能精确断言「参数解析失败时根本没碰服务」。
 *
 * 文案与 182 上 JVM 生产容器的逐条实测对齐（见台账 2026-11-24 节）。
 */

interface Calls {
  dictDataSimpleList: number
  dictDataByType: string[]
  dictDataPage: DictDataPageQuery[]
  dictDataGet: string[]
  dictTypeSimpleList: number
  dictTypePage: DictTypePageQuery[]
  dictTypeGet: string[]
  configPage: { readonly query: FoundationPageQuery; readonly condition: ConfigCondition }[]
  configSimpleList: ConfigCondition[]
  configGet: string[]
  configValuesByKey: string[]
}

function recordingApi() {
  const calls: Calls = {
    dictDataSimpleList: 0,
    dictDataByType: [],
    dictDataPage: [],
    dictDataGet: [],
    dictTypeSimpleList: 0,
    dictTypePage: [],
    dictTypeGet: [],
    configPage: [],
    configSimpleList: [],
    configGet: [],
    configValuesByKey: [],
  }
  const empty = <T>(): FoundationPage<T> => ({ list: [], total: '0' })
  const api: FoundationApi = {
    async dictDataSimpleList(): Promise<readonly DictDataView[]> {
      calls.dictDataSimpleList += 1
      return []
    },
    async dictDataByType(type: string): Promise<readonly never[]> {
      calls.dictDataByType.push(type)
      return []
    },
    async dictDataPage(query: DictDataPageQuery): Promise<FoundationPage<never>> {
      calls.dictDataPage.push(query)
      return empty()
    },
    async dictDataGet(id: string): Promise<DictDataView | null> {
      calls.dictDataGet.push(id)
      return null
    },
    async dictDataListByCondition(): Promise<readonly DictDataView[]> {
      return []
    },
    async dictTypeSimpleList(): Promise<readonly DictTypeView[]> {
      calls.dictTypeSimpleList += 1
      return []
    },
    async dictTypePage(query: DictTypePageQuery): Promise<FoundationPage<never>> {
      calls.dictTypePage.push(query)
      return empty()
    },
    async dictTypeGet(id: string): Promise<DictTypeView | null> {
      calls.dictTypeGet.push(id)
      return null
    },
    async dictTypeListByCondition(): Promise<readonly DictTypeView[]> {
      return []
    },
    async dictJdbc2EnumOptions() {
      return {
        targetModules: [],
        ownerPackages: [],
        outputPackages: [],
        defaultOutputMode: 'source',
        defaultOutputPackage: 'site.addzero.generated',
      }
    },
    async configPage(query: FoundationPageQuery, condition: ConfigCondition): Promise<FoundationPage<ConfigView>> {
      calls.configPage.push({ query, condition })
      return empty()
    },
    async configSimpleList(condition: ConfigCondition): Promise<readonly ConfigView[]> {
      calls.configSimpleList.push(condition)
      return []
    },
    async configListByCondition(): Promise<readonly ConfigView[]> {
      return []
    },
    async configGet(id: string): Promise<ConfigView | null> {
      calls.configGet.push(id)
      return null
    },
    async configValuesByKey(key: string): Promise<readonly string[]> {
      calls.configValuesByKey.push(key)
      return []
    },
  }
  return { api, calls }
}

/** 写侧调用的记录形状：读用例不关心写，但工厂现在必须收到写服务。 */
interface WriteCalls {
  readonly create: { readonly model: FoundationWriteModelCode; readonly body: Readonly<Record<string, unknown>> }[]
  readonly upsert: { readonly model: FoundationWriteModelCode; readonly body: Readonly<Record<string, unknown>> }[]
  readonly update: { readonly model: FoundationWriteModelCode; readonly body: Readonly<Record<string, unknown>> }[]
  readonly deleted: { readonly model: FoundationWriteModelCode; readonly id: string }[]
  readonly deletedList: { readonly model: FoundationWriteModelCode; readonly ids: readonly string[] }[]
}

/**
 * 记录型写服务：只证明「协议怎么翻成写侧的调用」，不碰库。
 *
 * 返回 `{ kind: 'dictType' }` 之类的哑响应 —— 读用例只需要路由不炸；
 * 写响应的形状由 `write.test.ts` 在真 sql.js 上守。
 */
function recordingWrite(): { readonly write: FoundationWriteApi; readonly calls: WriteCalls } {
  const calls: WriteCalls = { create: [], upsert: [], update: [], deleted: [], deletedList: [] }
  const bodyOf = (body: Readonly<Record<string, unknown>>) => body
  const write: FoundationWriteApi = {
    async create(model, _context, body) {
      calls.create.push({ model, body: bodyOf(body) })
      return {} as never
    },
    async upsert(model, _context, body) {
      calls.upsert.push({ model, body: bodyOf(body) })
      return {} as never
    },
    async update(model, _context, body) {
      calls.update.push({ model, body: bodyOf(body) })
      return 1
    },
    async delete(model, id) {
      calls.deleted.push({ model, id })
      return true
    },
    async deleteList(model, ids) {
      calls.deletedList.push({ model, ids })
      return true
    },
  }
  return { write, calls }
}

/** 读用例的默认写桩：任何一个测试都用不上它的记录。 */
const WRITE_STUB = recordingWrite().write

function dataModule(api: FoundationApi, write: FoundationWriteApi = WRITE_STUB) {
  return dictDataHttpPlugin(api, write)
}
function typeModule(api: FoundationApi, write: FoundationWriteApi = WRITE_STUB) {
  return dictTypeHttpPlugin(api, write)
}
function configModule(api: FoundationApi, write: FoundationWriteApi = WRITE_STUB) {
  return configHttpPlugin(api, write)
}

/** 不带请求体的 `GET`；`query` 用原始串拼接，便于构造重复键与空值。 */
/** 用例里的登录主体（路由层只判「有没有」，不判角色）。 */
const AUTHORIZED = { principal: { userId: 1, tenantId: "0" }, visitTenantId: "0", accessToken: null }

async function get(
  app: HttpPlugin,
  path: string,
  query = '',
): Promise<unknown> {
  return app.handle({
    request: new Request(`http://route.test/admin-api${path}${query}`),
    path,
    query: new URLSearchParams(query),
    // 这里必须给**有主体**的上下文：`defineHttpPlugin` 自动装上了「非匿名路由需要主体」
    // 的鉴权切面。以前这里是 `{}` 而全部端点 200，说明这一族路由对匿名请求是放行的。
    //
    // 本包要证明的是「参数形状与委托关系」，与「谁被允许调用」无关，所以给一个登录主体。
    context: AUTHORIZED,
  })
}

async function call(
  app: HttpPlugin,
  path: string,
  init: { readonly method?: string; readonly body?: string; readonly query?: string },
): Promise<unknown> {
  return rawCall(app, path, init.method ?? 'GET', 'application/json', init.body, init.query)
}

/**
 * 指定 `Content-Type`（或**不给**）的调用。
 *
 * 写端点用 `call.receiveCrudEntity<T>()` = `receiveText()` + `readValue` 接收，**不看**
 * Content-Type：`text/plain` 与完全不带 `content-type` 的合法 JSON 在 JVM 上都是 200
 * （`g4.py` 前两组）。所以这一层要能把 `contentType` 传成 `null`。
 */
async function rawCall(
  app: HttpPlugin,
  path: string,
  method: string,
  contentType: string | null,
  body?: string,
  query = '',
): Promise<unknown> {
  const headers: Record<string, string> = contentType === null ? {} : { 'content-type': contentType }
  return app.handle({
    request: new Request(`http://route.test/admin-api${path}${query}`, {
      method,
      ...(body === undefined ? {} : { body, headers }),
    }),
    path,
    query: new URLSearchParams(query),
    context: AUTHORIZED,
  })
}

async function failureOf(promise: Promise<unknown>): Promise<{ status: number; message: string }> {
  const caught = await promise.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { status: caught.status, message: caught.message }
}

const SIMPLE_LIST_ALIASES = [
  '/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple', '/list-by-condition',
] as const

describe('字典数据路由', () => {
  test('六个 simple-list 别名全部命中，且忽略任何查询参数', async () => {
    const { api, calls } = recordingApi()
    const module = dataModule(api)
    for (const alias of SIMPLE_LIST_ALIASES) {
      expect(await get(module, `/system/dict-data${alias}`)).toEqual([])
      // 带参数也不变：Kotlin `simpleList()` 根本不读条件。
      expect(await get(module, `/system/dict-data${alias}`, '?status=0&dictType=node_type')).toEqual([])
    }
    expect(calls.dictDataSimpleList).toBe(SIMPLE_LIST_ALIASES.length * 2)
  })

  test('page 的缺省值、空值与类型错误', async () => {
    const { api, calls } = recordingApi()
    const module = dataModule(api)

    await get(module, '/system/dict-data/page')
    expect(calls.dictDataPage[0]).toEqual({
      pageNo: 1, pageSize: 10, keyword: null, status: null, dictType: null,
    })

    await get(module, '/system/dict-data/page', '?pageNo=2&pageSize=5&keyword=%E4%BA%A7%E5%93%81&status=0&dictType=node_type')
    expect(calls.dictDataPage[1]).toEqual({
      pageNo: 2, pageSize: 5, keyword: '产品', status: 0, dictType: 'node_type',
    })

    // `?pageNo=`（空串）是格式错误，不是「取默认值」。
    expect(await failureOf(get(module, '/system/dict-data/page', '?pageNo='))).toEqual({
      status: 400, message: '请求参数 pageNo 格式错误',
    })
    expect(await failureOf(get(module, '/system/dict-data/page', '?pageSize='))).toEqual({
      status: 400, message: '请求参数 pageSize 格式错误',
    })
    expect(await failureOf(get(module, '/system/dict-data/page', '?pageNo=abc'))).toEqual({
      status: 400, message: '请求参数 pageNo 格式错误',
    })
    // 超出 int32 也是格式错误（Kotlin 的 `Int` 委托解析）。
    expect(await failureOf(get(module, '/system/dict-data/page', '?pageNo=2147483648'))).toEqual({
      status: 400, message: '请求参数 pageNo 格式错误',
    })
    // `1.0` 不是整数词法。
    expect(await failureOf(get(module, '/system/dict-data/page', '?pageNo=1.0'))).toEqual({
      status: 400, message: '请求参数 pageNo 格式错误',
    })
    expect(await failureOf(get(module, '/system/dict-data/page', '?status=abc'))).toEqual({
      status: 400, message: '请求参数 status 格式错误',
    })
    // `?status=`（空串）也是 400 —— 条件参数的委托同样是 `Int?`。
    expect(await failureOf(get(module, '/system/dict-data/page', '?status='))).toEqual({
      status: 400, message: '请求参数 status 格式错误',
    })
    // 空白条件等于不传：`dictType=%20` 真库实测 200 全量。
    await get(module, '/system/dict-data/page', '?dictType=%20')
    expect(calls.dictDataPage.at(-1)).toEqual({
      pageNo: 1, pageSize: 10, keyword: null, status: null, dictType: null,
    })
  })

  test('重复的委托参数是 400（Kotlin 的 getAll 分支）', async () => {
    const { api } = recordingApi()
    const module = dataModule(api)
    for (const [query, name] of [
      ['?pageNo=2&pageNo=1', 'pageNo'],
      ['?keyword=a&keyword=b', 'keyword'],
      ['?dictType=a&dictType=b', 'dictType'],
      ['?status=1&status=0', 'status'],
    ] as const) {
      expect(await failureOf(get(module, '/system/dict-data/page', query))).toEqual({
        status: 400, message: `请求参数 ${name} 格式错误`,
      })
    }
  })

  test('get?id= 的三种失败与两种成功', async () => {
    const { api, calls } = recordingApi()
    const module = dataModule(api)

    // 完全不带 id → 不能为空。
    expect(await failureOf(get(module, '/system/dict-data/get'))).toEqual({
      status: 400, message: '请求参数 id 不能为空',
    })
    // `?id=` → 格式错误（不是「不能为空」）。
    expect(await failureOf(get(module, '/system/dict-data/get', '?id='))).toEqual({
      status: 400, message: '请求参数 id 格式错误',
    })
    for (const bad of ['abc', '1.0', '%2016%20', '9223372036854775808']) {
      expect(await failureOf(get(module, '/system/dict-data/get', `?id=${bad}`))).toEqual({
        status: 400, message: '请求参数 id 格式错误',
      })
    }
    // 19 位 id 与带正号的 id 都合法，且**按字符串**交给服务（不经过 number）。
    expect(await get(module, '/system/dict-data/get', '?id=2080523674778288136')).toBeNull()
    expect(await get(module, '/system/dict-data/get', '?id=%2B16')).toBeNull()
    expect(await get(module, '/system/dict-data/get', '?id=9223372036854775807')).toBeNull()
    expect(calls.dictDataGet).toEqual(['2080523674778288136', '16', '9223372036854775807'])
  })

  test('type 的两个空白分支与缺参', async () => {
    const { api, calls } = recordingApi()
    const module = dataModule(api)

    expect(await failureOf(get(module, '/system/dict-data/type'))).toEqual({
      status: 400, message: '请求参数 type 不能为空',
    })
    // `?type=` 与 `?type=%20` 都是 200 `[]`：String 委托只要求键存在。
    expect(await get(module, '/system/dict-data/type', '?type=')).toEqual([])
    expect(await get(module, '/system/dict-data/type', '?type=%20')).toEqual([])
    expect(calls.dictDataByType).toEqual(['', ' '])
  })

  test('五条写端点转给写服务，`export-excel` 仍是 NOT_HANDLED', async () => {
    const { api } = recordingApi()
    const { write, calls } = recordingWrite()
    const module = dataModule(api, write)

    await call(module, '/system/dict-data/create', {
      method: 'POST', body: '{"dictType":"node_type","label":"产品","value":"P","status":0}',
    })
    await call(module, '/system/dict-data/upsert', { method: 'POST', body: '{"value":"P"}' })
    await call(module, '/system/dict-data/update', { method: 'PUT', body: '{"id":29,"label":"改"}' })
    await call(module, '/system/dict-data/delete', { method: 'DELETE', query: '?id=29' })
    // 重复参数才是 `ids` 的唯一合法形状（`?ids=a,b` 在 JVM 上是 400）。
    await call(module, '/system/dict-data/delete-list', { method: 'DELETE', query: '?ids=29&ids=30' })

    expect(calls.create).toHaveLength(1)
    expect(calls.create[0]?.model).toBe('dictData')
    expect(calls.create[0]?.body).toEqual({ dictType: 'node_type', label: '产品', value: 'P', status: 0 })
    expect(calls.upsert[0]).toEqual({ model: 'dictData', body: { value: 'P' } })
    expect(calls.update[0]).toEqual({ model: 'dictData', body: { id: 29, label: '改' } })
    expect(calls.deleted).toEqual([{ model: 'dictData', id: '29' }])
    expect(calls.deletedList).toEqual([{ model: 'dictData', ids: ['29', '30'] }])

    // 三个模型的契约里没有 `EXPORT`：真 JVM 上这条路径根本不存在（匿名 404|404）。
    expect(await call(module, '/system/dict-data/export-excel', { method: 'GET' })).toBe(NOT_HANDLED)

    // `POST …/list-by-condition` 是**读**，不进写服务。
    expect(await call(module, '/system/dict-data/list-by-condition', {
      method: 'POST', body: '{}',
    })).toEqual([])
  })

  test('写请求体走宽容通道：不看 Content-Type（JVM 的 `receiveCrudEntity`）', async () => {
    const { api } = recordingApi()
    const { write, calls } = recordingWrite()
    const module = dataModule(api, write)

    // `text/plain` 在 JVM 上是 200（`g4.py` 第一组）。`receiveJsonBody` 会给 400 ——
    // 这正是本组端点与 `/system/post` 的口径分歧处。
    await rawCall(
      module,
      '/system/dict-data/create',
      'POST',
      'text/plain',
      '{"dictType":"a","label":"b","value":"c","status":0}',
    )
    // 完全不带 `content-type` 也是 200（同组第二格）。
    await rawCall(module, '/system/dict-data/create', 'POST', null, '{"dictType":"a","label":"c","value":"d","status":0}')
    expect(calls.create).toHaveLength(2)
  })

  test('`?ids=` 用逗号拼是 400（`legacyIdentifiers` 逐字复刻 Ktor 的 List<Long>）', async () => {
    const { api } = recordingApi()
    const { write, calls } = recordingWrite()
    const module = dataModule(api, write)
    expect(await failureOf(call(module, '/system/dict-data/delete-list', {
      method: 'DELETE', query: '?ids=29,30',
    }))).toEqual({ status: 400, message: '请求参数 ids 格式错误' })
    // 缺参是另一句文案；两者都不能走到写服务。
    expect(await failureOf(call(module, '/system/dict-data/delete-list', { method: 'DELETE' }))).toEqual({
      status: 400, message: '请求参数 ids 不能为空',
    })
    expect(calls.deletedList).toEqual([])
  })

  test('list-by-condition 的请求体形状错误是 400', async () => {
    const { api } = recordingApi()
    const module = dataModule(api)
    expect(await failureOf(call(module, '/system/dict-data/list-by-condition', {
      method: 'POST', body: '{oops',
    }))).toEqual({ status: 400, message: 'JSON 格式非法' })
    expect(await failureOf(call(module, '/system/dict-data/list-by-condition', {
      method: 'POST', body: '[]',
    }))).toEqual({ status: 400, message: '请求必须是 JSON 对象' })
  })
})

describe('字典类型路由', () => {
  test('六个别名、page、get、jdbc2enum-options', async () => {
    const { api, calls } = recordingApi()
    const module = typeModule(api)
    for (const alias of SIMPLE_LIST_ALIASES) {
      expect(await get(module, `/system/dict-type${alias}`)).toEqual([])
    }
    expect(calls.dictTypeSimpleList).toBe(SIMPLE_LIST_ALIASES.length)

    await get(module, '/system/dict-type/page', '?keyword=NODE&pageSize=-1')
    expect(calls.dictTypePage[0]).toEqual({
      pageNo: 1, pageSize: -1, keyword: 'NODE', status: null, dictType: null,
    })

    await get(module, '/system/dict-type/get', '?id=9400002')
    expect(calls.dictTypeGet).toEqual(['9400002'])
    expect(await failureOf(get(module, '/system/dict-type/get'))).toEqual({
      status: 400, message: '请求参数 id 不能为空',
    })

    // `jdbc2enum-options` 无参，也不读任何参数。
    expect(await get(module, '/system/dict-type/jdbc2enum-options', '?foo=bar')).toEqual({
      targetModules: [], ownerPackages: [], outputPackages: [],
      defaultOutputMode: 'source', defaultOutputPackage: 'site.addzero.generated',
    })
    // 写端点不再绕道 reserved：`POST create` 现在是一条真实路由，空体会被
    // `receiveCrudWriteBody` 挡在参数层（JVM 那边是 Jackson 的 `No content to map…`，
    // 本仓既有纪律是归一成一句中文 —— 台账「有意偏离」已记账）。
    expect(await failureOf(call(module, '/system/dict-type/create', { method: 'POST', body: '' }))).toEqual({
      status: 400, message: LEGACY_BODY_SHAPE_ERROR,
    })
  })
})

describe('系统参数路由', () => {
  test('page 与 simple-list 共享七个条件，未知参数静默忽略', async () => {
    const { api, calls } = recordingApi()
    const module = configModule(api)

    await get(module, '/infra/config/page', '?pageNo=1&pageSize=2&category=biz&key=init&name=%E7%94%A8%E6%88%B7&remark=x&type=1&value=v&visible=true&foo=bar')
    expect(calls.configPage[0]).toEqual({
      query: { pageNo: 1, pageSize: 2 },
      condition: { category: 'biz', key: 'init', name: '用户', remark: 'x', type: '1', value: 'v', visible: 'true' },
    })

    await get(module, '/infra/config/simple-list', '?category=')
    // 空串不参与条件（`configConditions` 里按空段丢弃）。
    expect(calls.configSimpleList[0]).toEqual({ category: '' })
  })

  test('重复的条件参数取第一个且不报错（与委托参数相反）', async () => {
    const { api, calls } = recordingApi()
    const module = configModule(api)
    await get(module, '/infra/config/page', '?key=a&key=b')
    expect(calls.configPage[0]?.condition).toEqual({ key: 'a' })
  })

  test('get 与 get-value-by-key', async () => {
    const { api, calls } = recordingApi()
    const module = configModule(api)

    await get(module, '/infra/config/get', '?id=2120913414637051904')
    expect(calls.configGet).toEqual(['2120913414637051904'])
    expect(await failureOf(get(module, '/infra/config/get'))).toEqual({
      status: 400, message: '请求参数 id 不能为空',
    })

    await get(module, '/infra/config/get-value-by-key', '?key=system.user.init-password')
    // `?key=` 是空串 —— 合法，落到服务上是「匹配不到」→ `[]`。
    await get(module, '/infra/config/get-value-by-key', '?key=')
    expect(calls.configValuesByKey).toEqual(['system.user.init-password', ''])
    expect(await failureOf(get(module, '/infra/config/get-value-by-key'))).toEqual({
      status: 400, message: '请求参数 key 不能为空',
    })
    expect(await failureOf(get(module, '/infra/config/get-value-by-key', '?key=a&key=b'))).toEqual({
      status: 400, message: '请求参数 key 格式错误',
    })
  })

  test('写端点按模型名 `systemConfig` 转给写服务；`export-excel` 仍是 NOT_HANDLED', async () => {
    const { api } = recordingApi()
    const { write, calls } = recordingWrite()
    const module = configModule(api, write)

    await call(module, '/infra/config/create', {
      method: 'POST', body: '{"category":"c","key":"k","name":"n","value":"v","visible":true}',
    })
    await call(module, '/infra/config/delete', { method: 'DELETE', query: '?id=7' })
    expect(calls.create[0]?.model).toBe('systemConfig')
    expect(calls.deleted).toEqual([{ model: 'systemConfig', id: '7' }])

    expect(await call(module, '/infra/config/export-excel', { method: 'GET' })).toBe(NOT_HANDLED)
  })
})

describe('三个模块的 routeKey', () => {
  test('各自只认自己的前缀', async () => {
    const { api } = recordingApi()
    expect(dataModule(api).routeKey).toBe('/system/dict-data')
    expect(typeModule(api).routeKey).toBe('/system/dict-type')
    expect(configModule(api).routeKey).toBe('/infra/config')
  })
})
