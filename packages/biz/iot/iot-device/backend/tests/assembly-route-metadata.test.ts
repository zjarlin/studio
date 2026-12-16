import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type AnyElysia, type RouteSpec } from '@zjarlin/platform-http/backend'
import { AssemblyRoutes } from '../controller/assembly-controller.ts'
import { ComponentController } from '../controller/component-controller.ts'
import { IngestionRoutes } from '../controller/ingestion-controller.ts'
import { IngestionPreviewService } from '../service/ingestion-preview-service.ts'
import { IngestionConfigValidationService } from '../service/ingestion-config-validation-service.ts'
import { OpcUaCertificateController } from '../controller/opcua-certificate-controller.ts'
import { DriverHostPortImpl } from '@zjarlin/iot-driver-ui/backend'

/**
 * 本包 70 条端点的**文档元数据**守卫（接口库的卡片标题 `summary` 与分栏 `tags`）。
 *
 * ## 这份用例守的不是业务语义
 *
 * 业务语义各有专门用例（`opcua-certificate` / `properties-endpoint` /
 * `events-endpoint` / `assembly-read-sqljs` …）。这里守的是接口库里**看得见**的两格：
 * 卡片标题与左侧分栏。缺了它们不会报错 —— `openapi.ts` 拿 `operationId` 兜底，
 * 于是卡片叫 `get_iot_device_assembly_effective_model`、侧边栏多出 `iot/device` 这种
 * 英文路径片段。这正是清账之前的状态（580 条 operation 里 464 条没有标题），
 * 而那一轮之前每一个相关用例都是绿的。
 *
 * ## 为什么断言「路由表」而不是渲染出的文档
 *
 * `RouteSpec.summary` / `.tags` 是**唯一**进文档的通道：`routesOf()` 从
 * `hooks.detail` 读，`openapi.ts` 再投影成 operation 的两格。渲染那一层已有
 * `platform-http/tests/openapi.test.ts` 逐格钉住，`backend-ts` 的
 * `tests/contracts/api-docs.test.ts` 又从真宿主打一遍全量（>500 条）。
 * 这里证明的是「本包 70 条全都声明了，标题是人话、分栏只有三个中文栏目」。
 *
 * 三段合起来才闭环；这一段不需要起 sqlite 宿主，改一个词立刻能看到。
 *
 * ## 为什么不需要真容器
 *
 * 六个 `@inject` 的 Service 都只在 handler 闭包里被读，构造路由表时一个都不碰
 * （与 `properties-endpoint.test.ts` / `opcua-certificate.test.ts` 同一处置）。
 * 给 `null as never` 就能拿到真的 `RouteSpec[]`。
 */

/** 三个分栏名；写成常量而不是四处字面量。 */
const ASSEMBLY_TAG = '物联网装配'
const COMPONENT_TAG = '物联网组件库'
const INGESTION_TAG = '协议接入'

/** 本包七条链（装配两条 + 组件库 + 协议接入三个前缀 + 证书一条）。 */
interface Chain {
  /** 接口基址（`routeKey`），报错时用来定位是哪条链。 */
  readonly key: string
  /** 该链的端点表。 */
  readonly app: AnyElysia
}

function assembly(): AssemblyRoutes {
  return new AssemblyRoutes(
    null as never, null as never, null as never, null as never,
    null as never, null as never, null as never, null as never, null as never,
  )
}

function chains(): readonly Chain[] {
  const routes = assembly()
  const ingestion = new IngestionRoutes(
    null as never,
    new IngestionPreviewService(),
    new IngestionConfigValidationService(),
    new DriverHostPortImpl({} as never),
  )
  return [
    { key: '/iot/device', app: routes.deviceHttpPlugin },
    { key: '/iot/product', app: routes.productHttpPlugin },
    { key: '/iot/component', app: new ComponentController(null as never, null as never).routeApp },
    { key: '/iot/driver-binding', app: ingestion.driverBindingHttpPlugin },
    { key: '/iot/thing-binding', app: ingestion.thingBindingHttpPlugin },
    { key: '/iot/ingestion', app: ingestion.ingestionHttpPlugin },
    { key: '/iot/opcua/certificates', app: new OpcUaCertificateController(null as never).routeApp },
  ]
}

/** 一条路由的可读标识；报错信息里能直接定位到注册行。 */
const idOf = (route: RouteSpec): string => `${route.method} ${route.path}`

/** 七条链的全部路由。 */
const allRoutes = (): readonly RouteSpec[] => chains().flatMap(({ app }) => routeSpecsOf(app))

/** 一条链上 `方法 完整路径 → summary`。键里必须带方法（同名不同方法是常态）。 */
function summariesOf(app: AnyElysia): Map<string, string> {
  return new Map(routeSpecsOf(app).map((route) => [idOf(route), route.summary ?? '']))
}

describe('本包 70 条端点的文档元数据', () => {
  test('七条链合计 70 条：装配 27 × 2、组件库 8、协议接入 7、证书 1', () => {
    /**
     * 协议接入从 10 条降到 4 条，随后随预览端点增至 6 条，再随只读配置校验增至 7 条：`/iot/{driver,thing}-binding` 的写侧三条
     * （`/create` / `/update` / `/delete`）**交给 `system-contract-crud`** 的
     * 契约 CRUD 注册（`HANDLED_ELSEWHERE` 里只留 `/page`）。
     *
     * 那三条的文档元数据也随之搬走 —— 由契约的 `displayName` 生成（`crudDetailOf`）。
     * 本文件只数**本包自己注册的**那几条；契约 CRUD 那边有
     * `contract-crud-controller` 自己的元数据用例。
     */
    const counts = chains().map(({ key, app }) => ({ key, count: routeSpecsOf(app).length }))
    expect(counts).toEqual([
      { key: '/iot/device', count: 27 },
      { key: '/iot/product', count: 27 },
      { key: '/iot/component', count: 8 },
      { key: '/iot/driver-binding', count: 1 },
      { key: '/iot/thing-binding', count: 1 },
      { key: '/iot/ingestion', count: 5 },
      { key: '/iot/opcua/certificates', count: 1 },
    ])
    expect(counts.reduce((sum, item) => sum + item.count, 0)).toBe(70)
  })

  test('每条路由都有非空 summary，且不是路径 / operationId 风格', () => {
    const problems: string[] = []
    for (const route of allRoutes()) {
      const id = idOf(route)
      const summary = route.summary
      // `summary` 在没声明时**根本不出现**（`routesOf()` 只在有值时写键），
      // 所以这里判的是 `undefined`，不是空串兜底。
      if (typeof summary !== 'string' || summary.trim() === '') {
        problems.push(`${id}：缺 summary（卡片标题会回落成 operationId）`)
        continue
      }
      // 三种典型写错法：抄了路径（`/iot/...` 或带 `{key}`）、抄了 operationId
      // （`get_iot_device_assembly`）、把 displayName 写成路径末段
      // （`thing-binding`、`assembly`）。
      if (summary.includes('/') || summary.includes('{')) problems.push(`${id}：summary 像路径（${summary}）`)
      if (/^[a-z]+(_[a-z]+){2,}$/.test(summary)) problems.push(`${id}：summary 是 operationId 风格（${summary}）`)
      if (/thing-binding|driver-binding|\biot\b|assembly|component/i.test(summary)) {
        problems.push(`${id}：summary 里漏出了路径片段（${summary}）`)
      }
    }
    expect(problems).toEqual([])
  })

  test('每条路由的 tags 恰为三个中文栏目之一，且分栏按领域而不是按前缀', () => {
    const allowed = new Set([ASSEMBLY_TAG, COMPONENT_TAG, INGESTION_TAG])
    const problems: string[] = []
    for (const route of allRoutes()) {
      const tags = route.tags
      if (tags === undefined || tags.length !== 1) {
        problems.push(`${idOf(route)}：tags 应为单元素数组，实际 ${JSON.stringify(tags)}`)
        continue
      }
      const [tag] = tags
      if (tag === undefined || !allowed.has(tag)) {
        problems.push(`${idOf(route)}：未知分栏 ${JSON.stringify(tag)}`)
      }
    }
    expect(problems).toEqual([])

    /**
     * 分栏必须**真的**按领域归组：协议接入的四个前缀在页面上是同一块面板的四个
     * 接口组（`HttpIotIngestionService.bootstrap()` 一次性并发取），按前缀分四栏
     * 会把一块面板拆成四块 —— 而这件事在任何类型检查里都看不出来。
     */
    const tagsByPrefix = new Map(chains().map(({ key, app }) => [
      key,
      [...new Set(routeSpecsOf(app).flatMap((route) => route.tags ?? []))],
    ]))
    expect(tagsByPrefix).toEqual(new Map([
      ['/iot/device', [ASSEMBLY_TAG]],
      ['/iot/product', [ASSEMBLY_TAG]],
      ['/iot/component', [COMPONENT_TAG]],
      ['/iot/driver-binding', [INGESTION_TAG]],
      ['/iot/thing-binding', [INGESTION_TAG]],
      ['/iot/ingestion', [INGESTION_TAG]],
      ['/iot/opcua/certificates', [INGESTION_TAG]],
    ]))
  })

  test('装配工作台：设备版标题写「设备」、产品版写「产品」，逐条对齐动作词表', () => {
    const routes = assembly()
    for (const [app, kind, name] of [
      [routes.deviceHttpPlugin, 'device', '设备'],
      [routes.productHttpPlugin, 'product', '产品'],
    ] as const) {
      const summaries = summariesOf(app)
      // 与 `kind` 无关的三条：服务侧两支只有设备能跑（或本来就与设备无关），
      // 所以产品版与设备版标题逐字相同。
      const independent: Record<string, string> = {
        'POST': '套用产品模板生成设备装配',
        'GET-description': '导出设备 Thing Description 文档',
        'GET-connections': '查询现场连接清单',
      }
      expect({
        applyProduct: summaries.get(`POST /iot/${kind}/assembly/apply-product`),
        description: summaries.get(`GET /iot/${kind}/assembly/description`),
        connections: summaries.get(`GET /iot/${kind}/assembly/connections`),
      }).toEqual({
        applyProduct: independent.POST,
        description: independent['GET-description'],
        connections: independent['GET-connections'],
      })

      const expected: Record<string, string> = {
        [`GET /iot/${kind}/assembly`]: `查询${name}装配配置`,
        [`PUT /iot/${kind}/assembly`]: `保存${name}装配配置`,
        [`POST /iot/${kind}/assembly/stop`]: `停用${name}采集`,
        [`GET /iot/${kind}/assembly/models`]: `查询${name}可用物模型列表`,
        [`POST /iot/${kind}/assembly/models`]: `发布${name}物模型新版本`,
        [`DELETE /iot/${kind}/assembly/models/:modelId`]: `删除${name}物模型`,
        [`GET /iot/${kind}/assembly/capabilities`]: `查询${name}可用协议驱动`,
        [`GET /iot/${kind}/assembly/effective-model`]: `查询${name}有效物模型`,
        [`GET /iot/${kind}/assembly/latest`]: `查询${name}最新采样`,
        [`GET /iot/${kind}/assembly/status`]: `查询${name}连接采集状态`,
        [`GET /iot/${kind}/assembly/history`]: `查询${name}历史采样`,
        [`GET /iot/${kind}/assembly/history-page`]: `分页查询${name}历史采样`,
        [`GET /iot/${kind}/assembly/statistics`]: `查询${name}属性统计`,
        [`GET /iot/${kind}/assembly/statistics/buckets`]: `查询${name}属性分桶统计`,
        [`GET /iot/${kind}/assembly/events`]: `查询${name}最新事件`,
        [`GET /iot/${kind}/assembly/operations`]: `查询${name}操作记录`,
        [`GET /iot/${kind}/assembly/event-types`]: `浏览${name} OPC UA 事件类型`,
        [`GET /iot/${kind}/assembly/thing/events/:key`]: `订阅${name}事件流`,
      }
      for (const [route, summary] of Object.entries(expected)) {
        expect({ kind, route, summary: summaries.get(route) }).toEqual({ kind, route, summary })
      }
    }
  })

  test('产品链上只能对设备执行的六条带「（仅设备）」，设备链一条都不带', () => {
    const routes = assembly()
    /**
     * 这六条在服务侧固定判 `kind !== 'device'` → 400
     * （`TelemetryQueryService.preview` 的「真实试读仅适用于设备」与
     * `OperationExecutionService.execute` 的「只有设备支持执行操作」）。
     * 它们仍注册在产品前缀下 —— Kotlin 的 `install(parent, kind)` 两条链装的是同一份
     * 代码，不注册会让匿名探测从 400 变成 404，泄露「哪条只有设备有」。
     * 所以产品版标题必须自己说明，否则接口库里就是一张「点了就 400」的卡片。
     */
    const deviceOnly = [
      ['POST', 'read'],
      ['POST', 'write'],
      ['POST', 'invoke'],
      ['GET', 'thing/properties/:key'],
      ['PUT', 'thing/properties/:key'],
      ['POST', 'thing/actions/:key'],
    ] as const

    const device = summariesOf(routes.deviceHttpPlugin)
    const product = summariesOf(routes.productHttpPlugin)
    for (const [method, tail] of deviceOnly) {
      const productSummary = product.get(`${method} /iot/product/assembly/${tail}`) ?? ''
      const deviceSummary = device.get(`${method} /iot/device/assembly/${tail}`) ?? ''
      expect({ method, tail, product: productSummary.endsWith('（仅设备）') })
        .toEqual({ method, tail, product: true })
      expect({ method, tail, device: deviceSummary.includes('（仅设备）') })
        .toEqual({ method, tail, device: false })
      // 两个前缀上的标题只应差「设备/产品」与那个后缀 —— 词表的其余部分必须同源。
      expect(productSummary.replace('（仅设备）', '').replace('产品', '设备')).toBe(deviceSummary)
    }
  })

  test('组件库八条标题逐条对齐，分栏是「物联网组件库」', () => {
    const app = new ComponentController(null as never, null as never).routeApp
    expect(summariesOf(app)).toEqual(new Map([
      ['GET /iot/component', '查询组件列表'],
      ['GET /iot/component/protocols', '查询组件可用协议驱动'],
      ['GET /iot/component/models', '查询物模型列表'],
      ['GET /iot/component/models/:modelId', '查询物模型详情'],
      ['POST /iot/component/models', '发布物模型新版本'],
      ['POST /iot/component', '保存组件'],
      ['PUT /iot/component', '更新组件'],
      ['DELETE /iot/component/:id', '删除组件'],
    ]))
  })

  test('协议接入七条标题逐条对齐（两类绑定同一个动词，名词各自正确）', () => {
    const ingestion = new IngestionRoutes(
      null as never,
      new IngestionPreviewService(),
      new IngestionConfigValidationService(),
      new DriverHostPortImpl({} as never),
    )
    const summaries = new Map<string, string>()
    for (const app of [
      ingestion.driverBindingHttpPlugin,
      ingestion.thingBindingHttpPlugin,
      ingestion.ingestionHttpPlugin,
    ]) {
      for (const [id, summary] of summariesOf(app)) summaries.set(id, summary)
    }
    /**
     * `driver-binding` 与 `thing-binding` 走**同一个**工厂（`defineBindingRoutes`），
     * 差别只有 `kind`。把词表写成工厂内的字面量常量，两条链的标题就会全叫
     * 「驱动绑定」—— 编译过、用例过，只有卡片说不通。逐条列出来才挡得住。
     *
     * 写侧三条（`/create` / `/update` / `/delete`）不在这张表里：它们由
     * `system-contract-crud` 注册，标题由契约 `displayName` 生成。
     */
    expect(summaries).toEqual(new Map([
      ['GET /iot/driver-binding/page', '分页查询驱动绑定'],
      ['GET /iot/thing-binding/page', '分页查询点位绑定'],
      ['GET /iot/ingestion/connection-schema', '查询连接绑定表单 schema'],
      ['GET /iot/ingestion/binding-schema', '查询点位绑定表单 schema'],
      ['POST /iot/ingestion/config/validate', '校验协议接入配置'],
      ['POST /iot/ingestion/decode-preview', '解码协议报文预览'],
      ['POST /iot/ingestion/encode-preview', '编码协议报文预览'],
    ]))
  })

  test('证书上传：标题、分栏、rawBody 都在，且没有 rawResponse、不匿名', () => {
    const app = new OpcUaCertificateController(null as never).routeApp
    const upload = routeSpecsOf(app)
      .find((route) => route.method === 'POST' && route.path === '/iot/opcua/certificates/upload')
    expect(upload).toBeDefined()
    /**
     * 这条**只有 `rawBody`**：正文是 multipart 字节，必须原样转发；响应却是普通
     * JSON 信封里的 `{reference, fileName}`，所以**没有** `rawResponse`。
     * 两个开关正交 —— 一起加上会让响应体变成 `Response` 对象本身。
     */
    expect({
      summary: upload?.summary,
      tags: upload?.tags,
      rawBody: upload?.rawBody,
      rawResponse: upload?.rawResponse,
      anonymous: upload?.anonymous,
    }).toEqual({
      summary: '上传 OPC UA 客户端证书',
      tags: [INGESTION_TAG],
      rawBody: true,
      rawResponse: undefined,
      anonymous: undefined,
    })
  })

  test('原样开关没被 detail 覆盖掉：八条 rawResponse + 一条 rawBody', () => {
    const routes = allRoutes()
    const find = (method: string, path: string): RouteSpec | undefined =>
      routes.find((route) => route.method === method && route.path === path)

    /**
     * `detail` 是**一个**对象：写 `{ detail: assemblyDetailOf(…) }` 会把原有的
     * `rawResponse` / `rawBody` 覆盖掉，而类型检查完全允许（两个键都是可选的、
     * 也都在 `RouteMeta` 上）。症状分别是：
     *
     * - 丢 `rawResponse`：`0` / `false` / `""` 被套成 `{"code":0,"data":0}`；
     *   SSE 的 `content-type` 变成 `application/json`（`EventSource` 直接拒收）；
     *   `204` 变 `200`；`application/td+json` 变 `application/json`。
     * - 丢 `rawBody`：multipart 正文一个字都不转发，服务端报
     *   「缺少名为 file 的证书文件」—— 看起来像客户端没传文件。
     */
    const rawResponseRoutes = ['/iot/device', '/iot/product'].flatMap((base) => [
      ['GET', `${base}/assembly/thing/properties/:key`],
      ['PUT', `${base}/assembly/thing/properties/:key`],
      ['POST', `${base}/assembly/thing/actions/:key`],
      ['GET', `${base}/assembly/thing/events/:key`],
    ] as const)

    for (const [method, path] of rawResponseRoutes) {
      const route = find(method, path)
      expect({ method, path, rawResponse: route?.rawResponse, hasSummary: Boolean(route?.summary) })
        .toEqual({ method, path, rawResponse: true, hasSummary: true })
    }

    expect(find('POST', '/iot/opcua/certificates/upload')?.rawBody).toBe(true)
  })

  test('summary 不重复：同一句话只能出现在同一件事上', () => {
    /**
     * 唯一允许的重复是设备/产品两条链上那三条「与 `kind` 无关」的（见上面那条
     * 装配用例）：它们的产品版与设备版标题逐字相同，因为服务侧本来就只有设备能跑。
     * 除此之外任何重复都说明有人把常量抄错了位置（例如把驱动绑定的词表给了点位绑定）。
     */
    const shared = new Set([
      '套用产品模板生成设备装配',
      '导出设备 Thing Description 文档',
      '查询现场连接清单',
    ])
    const seen = new Map<string, string[]>()
    for (const route of allRoutes()) {
      if (route.summary === undefined) continue
      // 产品链的「（仅设备）」后缀让标题天然唯一，先去后缀再比。
      const bare = route.summary.replace('（仅设备）', '')
      seen.set(bare, [...(seen.get(bare) ?? []), idOf(route)])
    }
    const offenders = [...seen.entries()]
      .filter(([, ids]) => ids.length > 1)
      .filter(([summary]) => !shared.has(summary))
      .map(([summary, ids]) => `${summary} → ${ids.join(' / ')}`)
    expect(offenders).toEqual([])
  })
})
