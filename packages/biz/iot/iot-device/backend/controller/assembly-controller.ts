/**
 * 装配工作台（`/iot/{device,product}/assembly`）的旧协议路由。
 *
 * Kotlin 侧由 `IotAssemblyController.install(parent, kind)` 挂在两个既有聚合
 * 控制器之下，所以这里登记两个 `AnyElysia`，`routeKey` 与 `AssetController` 的
 * `/iot/device` / `/iot/product` **相同** —— `官方 Elysia App` 会把同一
 * 前缀下的多个模块按最长前缀逐个分发，子路径互不重叠即可共存。
 *
 * 覆盖的端点：
 *
 * - `GET /iot/{kind}/assembly` → 完整 `AssemblyView`
 * - `PUT /iot/{kind}/assembly` → 保存完整配置，返回新的 `AssemblyView`
 * - `POST /iot/{kind}/assembly/stop` → 停用采集 + revision+1（Kotlin `AssemblyWriter.stop`）
 * - `POST /iot/device/assembly/apply-product` → 复制产品模板到设备装配（Kotlin `AssemblyWriter.applyProduct`）
 * - `GET /iot/{kind}/assembly/models` → `ModelDocument[]`
 * - `POST /iot/{kind}/assembly/models` / `DELETE .../models/{modelId}` → 物模型库写侧
 * - `GET /iot/{kind}/assembly/capabilities` → `{ drivers }`
 * - `GET /iot/{kind}/assembly/effective-model` → `{ document }`（有效物模型）
 * - `GET /iot/device/assembly/description` → 原始 `application/td+json`（设备 TD）
 * - `GET /iot/{kind}/assembly/connections` → 租户级现场连接下拉清单
 * - `GET /iot/{kind}/assembly/event-types` → OPC UA EventType 子树浏览
 * - `POST /iot/{kind}/assembly/read` → 按 component 选点的试读清单（无设备会话时回最近采样）
 * - `POST /iot/device/assembly/{write,invoke}` → 设备操作（幂等领单 + 操作记录）
 * - `GET /iot/{kind}/assembly/{latest,status,history,history-page,statistics,statistics/buckets,events,operations}` → 运行时数据
 *
 * 该路由的鉴权只校验登录；Kotlin 的租户判定在 `AssemblyDatabase.owner` 里，
 * TS 侧由 `AssemblyViewService.view()` / `ownerNodeId()` 用 `visitTenantIdOf(context)` 完成。
 *
 * ## 为什么是一个路由类 + 两个身份薄壳
 *
 * `ApiController.routeKey` 是**单个**字符串，而本模块要挂两个前缀。路由体由
 * {@link AssemblyRoutes} 一次建好（`@Single()`，七个 Service 全由 `@inject` 给），
 * {@link AssemblyDeviceController} / {@link AssemblyProductController} 只认领各自那份
 * —— 与 `system-message` 的别名 Controller 同一形态。这样 `routeAppsOf()` 的
 * 端点冲突检测看到的仍是「每条 (方法,路径) 只有一个声明者」。
 */
import { ApiController, createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt, parseJsonWithNumberSources, type NumberSources } from '@zjarlin/json-kit/shared'
import { EVENT_CONDITION_OPERATORS } from '../../shared/event-binding.ts'
import { parseJsonPreservingNumbers, stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { rawJsonNumber } from '../../shared/json-token.ts'
import type {
  ActionBinding,
  ActionStep,
  AssemblyConfiguration,
  AssemblyEventView,
  AssemblyOperationInput,
  ComponentInstance,
  ComponentProtocol,
  ConnectionConfiguration,
  EventBinding,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { businessError, type LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { DriverHostPort } from '@zjarlin/iot-driver-ui/shared'
import {
  ASSEMBLY_BODY_SHAPE_ERROR,
  assemblyBodyShapeError,
  assemblyOwnerText,
  bodyArrayOf,
  bodyBool,
  bodyDouble,
  bodyElement,
  bodyInteger,
  optionalBodyObject,
  optionalBodyText,
  optionalTextField,
  requiredBodyObject,
  requiredBodyText,
} from './assembly-parameters.ts'
import { instantMillisOrNull } from '@zjarlin/platform-wire/backend'
import { ktorIntOrNull, ktorLongTextOrNull, ktorTextOrNull } from '../ktor-query.ts'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { EffectiveModelService } from '../service/effective-model-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { AssemblyWriteService } from '../service/assembly-write-service.ts'
import { OperationExecutionService } from '../service/operation-execution-service.ts'
import { ThingDescriptionService } from '../service/thing-description-service.ts'
import { EventTypeBrowseService } from '../service/event-type-browse-service.ts'

const DEVICE_ROUTE_KEY = '/iot/device'
const PRODUCT_ROUTE_KEY = '/iot/product'
/** Kotlin `IotAssemblyController` 的 `/models` 默认值（组件库那份是 500）。 */
const DEFAULT_MODEL_LIMIT = 1000

/** `/assembly/history` 的默认窗口 1 小时（`history-page`/`statistics` 是 24 小时）。 */
const HISTORY_WINDOW_MILLIS = 60 * 60 * 1000

/** `/assembly/history-page`、`/statistics*` 的默认窗口 24 小时。 */
const DEFAULT_WINDOW_MILLIS = 24 * 60 * 60 * 1000

/**
 * 装配工作台 52 条端点（26 × 设备/产品两条链）在接口库里的分栏。
 *
 * 分栏要少而稳定（`api-library-openapi-sync` 的判据）：本包的三组端点各占一栏 ——
 * `物联网装配`（装配工作台本身）、`物联网组件库`（`/iot/component`）、
 * `协议接入`（`/iot/{driver,driver-binding,thing-binding,ingestion}` 与证书上传）。
 * 一端点一栏会把侧边栏打散成五十多项。
 */
const ASSEMBLY_TAG = '物联网装配'

/**
 * 装配工作台二十六条端点的标题词表：`summary` = 动作 + 对象。
 *
 * ## 为什么是「一个动作一句话」而不是 `crudDetailOf` 的九格
 *
 * 这二十六条**不是** CRUD：`/assembly` 读写的是整张装配图（`iot_node` + 边 +
 * 组件实例），`/assembly/{read,write,invoke,stop}` 是一次性执行，`/assembly/thing/**`
 * 四条是 WoT 子资源（其中三条返回原始响应体、一条是 SSE）。硬套九格会得到
 * 「新建设备装配」「删除设备物模型列表」这类标题 —— 编译过、用例过，只有卡片说不通。
 *
 * 对象名随 `kind` 变（`设备` / `产品`），所以这里存的是**函数**而不是成品字符串：
 * 一份表喂两条链，写成常量会让产品的 26 条标题全叫「设备」。
 *
 * ## 产品链上有八条其实只能对设备执行
 *
 * `apply-product` / `description` 在服务侧固定 `kind !== 'device'` → 400
 * （「产品模板只能应用到设备」/「产品请导出物模型」）；`read` / `write` / `invoke` /
 * `thing/properties`（`GET` + `PUT`）/ `thing/actions` 走同一道判据
 * （`TelemetryQueryService.preview` 与 `OperationExecutionService.execute` 的
 * 「真实试读仅适用于设备」/「只有设备支持执行操作」）。它们**仍然要注册在产品前缀下**
 * —— Kotlin 的 `install(parent, kind)` 两条链装的是同一份代码，不注册会让匿名探测
 * 从 400 变成 404，从而泄露「哪条只有设备有」。
 *
 * 所以产品链上标题里带 `产品` 的那六条（{@link DEVICE_ONLY}）必须再加 `（仅设备）`：
 * 卡片写着「试读产品点位」而实际一个 400 回去，是文档在说假话 —— 而这类谎言没有
 * 任何用例会红。另两条（`apply-product` / `description`）的标题本来就写「设备」，
 * 再加后缀是重复，所以不在那个集合里。
 */
const ASSEMBLY_SUMMARIES = {
  VIEW: (name: string) => `查询${name}装配配置`,
  SAVE: (name: string) => `保存${name}装配配置`,
  STOP: (name: string) => `停用${name}采集`,
  APPLY_PRODUCT: () => '套用产品模板生成设备装配',
  MODELS: (name: string) => `查询${name}可用物模型列表`,
  PUBLISH_MODEL: (name: string) => `发布${name}物模型新版本`,
  REMOVE_MODEL: (name: string) => `删除${name}物模型`,
  CAPABILITIES: (name: string) => `查询${name}可用协议驱动`,
  CONNECTIONS: () => '查询现场连接清单',
  EVENT_TYPES: (name: string) => `浏览${name} OPC UA 事件类型`,
  EFFECTIVE_MODEL: (name: string) => `查询${name}有效物模型`,
  DESCRIPTION: () => '导出设备 Thing Description 文档',
  READ_PROPERTY: (name: string) => `读取${name}单个属性值`,
  WRITE_PROPERTY: (name: string) => `写入${name}单个属性值`,
  INVOKE_ACTION: (name: string) => `调用${name}动作`,
  EVENT_STREAM: (name: string) => `订阅${name}事件流`,
  PREVIEW: (name: string) => `试读${name}点位`,
  WRITE: (name: string) => `下发${name}属性写入`,
  INVOKE: (name: string) => `下发${name}动作调用`,
  LATEST: (name: string) => `查询${name}最新采样`,
  STATUS: (name: string) => `查询${name}连接采集状态`,
  HISTORY: (name: string) => `查询${name}历史采样`,
  HISTORY_PAGE: (name: string) => `分页查询${name}历史采样`,
  STATISTICS: (name: string) => `查询${name}属性统计`,
  BUCKET_STATISTICS: (name: string) => `查询${name}属性分桶统计`,
  EVENTS: (name: string) => `查询${name}最新事件`,
  OPERATIONS: (name: string) => `查询${name}操作记录`,
} as const

type AssemblyOperation = keyof typeof ASSEMBLY_SUMMARIES

/**
 * 产品链上只能对设备执行的那六条（理由见 {@link ASSEMBLY_SUMMARIES} 的「产品链」一节）。
 *
 * 写成集合而不是在调用点写 `if (kind === 'product' && operation === …)`：
 * 那会变成六处并列的条件，加一条时漏改一处也不会报错。
 */
const DEVICE_ONLY: ReadonlySet<AssemblyOperation> = new Set<AssemblyOperation>([
  'PREVIEW', 'WRITE', 'INVOKE', 'READ_PROPERTY', 'WRITE_PROPERTY', 'INVOKE_ACTION',
])

/**
 * 一条装配端点的文档字段，直接喂给 `createRoutePlugin` 的 `{ detail }`。
 *
 * 产品链上只能对设备执行的那六条（{@link DEVICE_ONLY}）在标题末尾带 `（仅设备）`：
 * 同一份动作词表喂两条链，产品版必须自己说明它为什么打不通，否则接口库里就是
 * 一张「点了就 400」的卡片。
 */
function assemblyDetailOf(kind: 'device' | 'product', operation: AssemblyOperation): LegacyRouteDetail {
  const name = kind === 'device' ? '设备' : '产品'
  const summary = ASSEMBLY_SUMMARIES[operation](name)
  return {
    summary: kind === 'product' && DEVICE_ONLY.has(operation) ? `${summary}（仅设备）` : summary,
    tags: [ASSEMBLY_TAG],
  }
}

@Single()
export class AssemblyRoutes {
  readonly deviceHttpPlugin: AnyElysia
  readonly productHttpPlugin: AnyElysia

  constructor(
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
    @inject(ComponentCatalogService) private readonly catalog: ComponentCatalogService,
    @inject(EffectiveModelService) private readonly effective: EffectiveModelService,
    @inject(TelemetryQueryService) private readonly telemetry: TelemetryQueryService,
    @inject(AssemblyWriteService) private readonly write: AssemblyWriteService,
    @inject(OperationExecutionService) private readonly operations: OperationExecutionService,
    @inject(ThingDescriptionService) private readonly descriptions: ThingDescriptionService,
    @inject(DriverHostPort) private readonly driverHost: DriverHostPort,
    @inject(EventTypeBrowseService) private readonly eventTypes: EventTypeBrowseService,
  ) {
    this.deviceHttpPlugin = this.define('device', DEVICE_ROUTE_KEY)
    this.productHttpPlugin = this.define('product', PRODUCT_ROUTE_KEY)
  }

  private define(kind: 'device' | 'product', routeKey: string): AnyElysia {
    return createRoutePlugin<HttpContext>(routeKey, (app: AnyElysia) => { defineRuntimeRoutes(app)
  .get('/assembly', ({ request, context }) => {
          return this.views.view(kind, assemblyOwnerText(request), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'VIEW'))
        // Kotlin 顺序：`call.receive<AssemblyConfiguration>()` **先于**
        // `call.assemblyOwner(kind)`（字节码里的调用点顺序）。所以这里先反序列化
        // 请求体、再取 `id` —— 反过来会让「客户端发了个坏请求体」报成「你的 id 不对」。
        .put('/assembly', ({ request, context, rawBody }) => {
          // Ktor 的 `assemblyOwner(kind)` 在路由体第一句（它在 `call.receive<T>()`
          // **之前**求值 —— 两个 `queryParameters["id"]` 委托只做「缺失/重复」判定，
          // 数值转换在 `AssemblyDatabase.owner()` 里）。所以这里先把原文取出来，
          // 顺序才对得上：`?id=abc` + 空体 → 请求体那句；无 `id` + 空体 → `id 不能为空`。
          const owner = assemblyOwnerText(request)
          const { body, origin } = receiveIndexedBody(rawBody, request.headers.get('content-type'))
          const configuration = configurationOf(body, origin)
          return this.write.save(kind, owner, configuration, visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'SAVE'))
        // Kotlin `AssemblyWriter.stop()`：停用采集 + revision+1，回读完整视图。
        .post('/assembly/stop', ({ request, context }) => {
          return this.write.stop(kind, assemblyOwnerText(request), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'STOP'))
        // Kotlin `IotAssemblyController` 的 `/apply-product`：复制产品模板的设备装配。
        // 这里返回完整 AssemblyView，与 Kotlin 一致。
        .post('/assembly/apply-product', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          // `DeviceOperationInput` 之外的一条：`ApplyProductInput(productId, expectedRevision)`
          // 两个都是非空 `String`，缺一个就是整个请求体那一句。
          const productId = requiredBodyText(body, 'productId')
          const expectedRevision = requiredBodyText(body, 'expectedRevision')
          return this.write.applyProduct(
            kind,
            owner,
            { productId, expectedRevision },
            visitTenantIdOf(context),
          )
        }, assemblyDetailOf(kind, 'APPLY_PRODUCT'))
        .get('/assembly/models', ({ request, context }) => {
          const query = searchParamsOf(request)
          // 绑定顺序 = Kotlin 的**读取顺序**（不是声明顺序）：委托属性在用到时才读。
          // 实测 `?limit=abc&latestOnly=1&latestOnly=1` → `请求参数 latestOnly 格式错误`，
          // `?limit=abc&keyword=a&keyword=b` → `请求参数 keyword 格式错误`，
          // `?limit=abc&latestOnly=a` → `请求参数 limit 格式错误`。
          const keyword = ktorTextOrNull(query, 'keyword')
          const latestOnly = queryFlagOf(ktorTextOrNull(query, 'latestOnly'))
          const limit = ktorIntOrNull(query, 'limit') ?? DEFAULT_MODEL_LIMIT
          return this.catalog.models(keyword, latestOnly, limit, visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'MODELS'))
        // Kotlin `IotAssemblyController` 的 POST/DELETE /models：租户级物模型库写侧。
        .post('/assembly/models', ({ request, context, rawBody }) => {
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.catalog.publishModel(
            // `ModelPublishInput(key, document)` 两个都是非空 `String`：缺 `document`
            // 是整句请求体错误；`key` 缺失也是（Jackson 的 `String` 不吃 `undefined`）。
            // 空串 `""` 才进业务层那个「模型键格式不合法」。
            { key: requiredBodyText(body, 'key'), document: requiredBodyText(body, 'document') },
            visitTenantIdOf(context),
          )
        }, assemblyDetailOf(kind, 'PUBLISH_MODEL'))
        .delete('/assembly/models/:modelId', ({ request, context }) => {
          // `/iot/device/assembly/models/<id>` → 去 API_PREFIX 后第 5 段。
          return this.catalog.removeModel(segmentOf(request, 5), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'REMOVE_MODEL'))
        .get('/assembly/capabilities', async () => {
          // 与组件库 `/iot/component/protocols` 同源：静态内置 + 已启用的运行期驱动。
          // 只读落库的声明快照，不执行作者源码；否则用户启用了自定义协议，装配页
          // 仍然只能看到内置协议，保存期却按动态目录放行，两页面的判据会分叉。
          return { drivers: await this.driverHost.visibleDrivers() }
        }, assemblyDetailOf(kind, 'CAPABILITIES'))
        // Kotlin `AssemblyReader.connections()`：租户级连接清单，不依赖 `id`。
        .get('/assembly/connections', ({ context }) => {
          return this.views.availableConnections(visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'CONNECTIONS'))
        // 事件类型树来自协议地址空间，不在本地物模型里。浏览只读，复用采集会话。
        .get('/assembly/event-types', ({ request, context }) => {
          const params = searchParamsOf(request)
          const rootAddress = ktorTextOrNull(params, 'rootAddress')
          const maxDepth = ktorIntOrNull(params, 'maxDepth')
          const maxNodes = ktorIntOrNull(params, 'maxNodes')
          return this.eventTypes.browse(
            kind,
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            ktorTextOrNull(params, 'connectionId') ?? '',
            {
              ...(rootAddress === null ? {} : { rootAddress }),
              ...(maxDepth === null ? {} : { maxDepth }),
              ...(maxNodes === null ? {} : { maxNodes }),
            },
          )
        }, assemblyDetailOf(kind, 'EVENT_TYPES'))
        // Kotlin `EffectiveModelService.document()`：本体 + 组件实例的能力并集。
        // document() 是异步的：必须 await 后再放进响应对象，否则 Elysia 序列化
        // 未兑现的 Promise 会得到 `{}`，接口返回空文档、页面统计恒为 0。
        .get('/assembly/effective-model', async ({ request, context }) => {
          return { document: await this.effective.document(kind, assemblyOwnerText(request), visitTenantIdOf(context)) }
        }, assemblyDetailOf(kind, 'EFFECTIVE_MODEL'))
        // Kotlin `IotThingDescriptionController`：设备 TD 下载（绕过统一信封）。
        .get('/assembly/description', ({ request, context }) => {
          return this.descriptions.describe(
            kind,
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            baseUrlOf(request),
          )
        }, assemblyDetailOf(kind, 'DESCRIPTION'))
        // Kotlin `IotThingDescriptionController` 的两条单值端点：`/thing/properties/{key}`。
        //
        // 与批量端点不是同一件事：详情页只拉一格时不该把整套点位试读一遍。语义照抄 Kotlin：
        // - GET 成功时**响应体就是那个值本身**（`respondRaw`，不套统一信封）；
        // - 质量不是 `OK` 时是 **503**（不是 200 带空值，否则前端分不清「读到 0」和「没读到」）；
        // - PUT 成功是 **204 无内容**；执行记录状态不是 `SUCCEEDED` 时是 **409**，
        //   文案里带操作记录 id，让用户能拿它去操作历史里对照。
        //
        // 两条都要 `id` + `key`：Kotlin 的 `assemblyOwner(kind)` 读 `id` 查询参数，
        // `key` 走路径参数，缺任一个都是 400。
        .get('/assembly/thing/properties/:key', async ({ request, context }) => {
          // `/iot/{kind}/assembly/thing/properties/<key>` → 去 API_PREFIX 后第 6 段
          //（第 4 段是 `thing`、第 5 段是 `properties`）。
          const key = requiredSegment(request, 6, 'key')
          // JVM 这条只读目标点：`DeviceOperations.preview(owner, setOf(key))`。
          // 传 `null` 会把整台设备的可读点位都轮询一遍，既慢又可能把别的点位
          // 因现场超时拖成 503。
          const samples = await this.telemetry.preview(
            kind,
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            null,
            key,
          )
          const sample = samples.find((item) => item.key === key)
          if (sample === undefined) {
            throw platformError('notFound', `属性 ${key} 不属于当前${kind === 'device' ? '设备' : '产品'}`)
          }
          if (sample.quality !== 'OK') {
            // Kotlin `throw BusinessException(503, ...)`：HTTP 仍是 200，业务码是 503。
            // 不能用 `platformError` —— 它的 kind 表里没有 5xx，硬塞 status 会被归一成 500。
            throw businessError(503, `属性读取质量：${sample.quality}`)
          }
          return jsonResponse(sample.value)
        }, { ...assemblyDetailOf(kind, 'READ_PROPERTY'), rawResponse: true })
        .put('/assembly/thing/properties/:key', async ({ request, context, rawBody }) => {
          const key = requiredSegment(request, 6, 'key')
          // 顺序：`id` 原文 → 请求体 → `id` 数值（在 service 里）。实测 `:48099` 上
          // 无 `id` + 空体回 `请求参数 id 不能为空`，所以这两句不能反过来。
          const owner = assemblyOwnerText(request)
          const value = receiveAnyJson(rawBody, request.headers.get('content-type'))
          // Thing 单值写是同步语义：JVM 在同一请求事务里执行并 `complete`，
          // 调用方拿到的必须是终态。批量 `/assembly/write` 仍用 `execute()` 保持
          // 队列语义，只在这里等待 worker 下发完成。
          const record = await this.operations.executeCurrentAndWait(
            kind,
            owner,
            visitTenantIdOf(context),
            'WRITE',
            {
              // Kotlin：`Idempotency-Key` 头缺省时现生成一个 UUID，**不**复用请求体里的值。
              requestKey: request.headers.get('idempotency-key') ?? crypto.randomUUID(),
              key,
              // Kotlin `call.receive<Any>()`：请求体整体就是这个属性的值 ——
              // 可以是 `42` / `"ON"` / `true` / `{"x":1}`，不限于对象。
              value,
            },
          )
          if (record.state !== 'SUCCEEDED') {
            throw businessError(409, `设备写入状态：${record.state}，操作记录：${record.id}`)
          }
          return new Response(null, { status: 204 })
        }, { ...assemblyDetailOf(kind, 'WRITE_PROPERTY'), rawResponse: true })
        // Kotlin `POST /thing/actions/{key}`：调用设备动作，把动作输出直接当响应体。
        //
        // 与 `POST /assembly/invoke` 的区别只有出口形状：那条返回完整操作记录（查历史用），
        // 这条返回**动作输出本身**（`respondRaw`），给详情页的按钮直接拿结果。
        // 输出选取照抄 Kotlin：只有一个输出就返回那个，多个返回数组，没有则 `null`
        //（Kotlin 的 `NullBody` 落到这里就是 JSON `null`）。
        .post('/assembly/thing/actions/:key', async ({ request, context, rawBody }) => {
          const key = requiredSegment(request, 6, 'key')
          // 顺序同上：`id` 原文 → 请求体 → `id` 数值。
          const owner = assemblyOwnerText(request)
          // `call.receiveNullable<Any>()`：**允许空体**（无参动作），空体给 `null`。
          const value = receiveNullableJson(rawBody, request.headers.get('content-type'))
          const record = await this.operations.executeCurrentAndWait(
            kind,
            owner,
            visitTenantIdOf(context),
            'INVOKE',
            {
              requestKey: request.headers.get('idempotency-key') ?? crypto.randomUUID(),
              key,
              value,
            },
          )
          if (record.state !== 'SUCCEEDED') {
            throw businessError(409, `设备动作状态：${record.state}，操作记录：${record.id}`)
          }
          return jsonResponse(actionOutputOf(record.result))
        }, { ...assemblyDetailOf(kind, 'INVOKE_ACTION'), rawResponse: true })
        // Kotlin `GET /thing/events/{key}`：SSE 事件流。
        //
        // 逐条对齐 Kotlin：
        // 1. 先校验「这个事件键已在装配里绑定」，没绑定直接抛（Kotlin 的 `require(...)`）——
        //    不能开了一条永远没数据的流让前端干等；
        // 2. 游标优先级 `Last-Event-ID` 头 > `?after` > `"0"`（浏览器自动重连时只会带前者）；
        // 3. 每秒拉一批最多 200 条，**只发 key 匹配的那些**，游标推到最后一条（含不匹配的
        //    —— Kotlin 的 `cursor = event.id` 在过滤前赋值，跳过的事件不会重放）；
        // 4. 一批为空就发 `: heartbeat`，让代理与浏览器知道连接还活着。
        //
        // 与 Kotlin 的差别只有取消路径：Kotlin 靠协程作用域随连接断开而取消，这里靠
        // `ReadableStream.cancel()` 清定时器。漏了 cancel 会让每个断开的客户端在服务端
        // 留一个永远跑着的定时器。
        .get('/assembly/thing/events/:key', async ({ request, context }) => {
          const key = requiredSegment(request, 6, 'key')
          const id = assemblyOwnerText(request)
          const tenantId = visitTenantIdOf(context)
          // 绑定校验在开流**之前**做：`preview()` 之外的错误都该是普通 HTTP 错误。
          const view = await this.views.view(kind, id, tenantId)
          if (!view.configuration.events.some((item) => item.key === key)) {
            throw platformError('validation', '事件尚未绑定')
          }
          // SSE 的 `?after` 与批量端点共用同一条绑定判据（重复键是 400，不是取第一个）。
          const after = ktorTextOrNull(searchParamsOf(request), 'after')
          const cursor = request.headers.get('last-event-id') ?? after ?? '0'
          return eventStream(this.telemetry, kind, id, tenantId, key, cursor)
        }, { ...assemblyDetailOf(kind, 'EVENT_STREAM'), rawResponse: true })
        // Kotlin `DeviceOperations.preview()`：按 component 选点的试读清单。
        .post('/assembly/read', ({ request, context }) => {
          return this.telemetry.preview(
            kind,
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            ktorTextOrNull(searchParamsOf(request), 'component'),
          )
        }, assemblyDetailOf(kind, 'PREVIEW'))
        // Kotlin `DeviceOperations.execute()`：设备写属性 / 调用动作（带幂等与操作记录）。
        //
        // 顺序实测（`:48099`）：`?id=abc` + 空体 → `请求体缺失…`；无 `id` + 空体 →
        // `请求参数 id 不能为空`；`?id=1` + 合法体 → `产品或设备不存在`。所以是
        // 「`id` 原文（只判缺失/重复）→ 请求体 → `id` 数值（在 service 里）」三段。
        .post('/assembly/write', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.operations.execute(
            kind,
            owner,
            visitTenantIdOf(context),
            'WRITE',
            operationInputOf(body),
          )
        }, assemblyDetailOf(kind, 'WRITE'))
        .post('/assembly/invoke', ({ request, context, rawBody }) => {
          const owner = assemblyOwnerText(request)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return this.operations.execute(
            kind,
            owner,
            visitTenantIdOf(context),
            'INVOKE',
            operationInputOf(body),
          )
        }, assemblyDetailOf(kind, 'INVOKE'))
        // 运行时只读：Kotlin `TelemetryQueries` + `OperationStore.history()`。
        .get('/assembly/latest', ({ request, context }) => {
          return this.telemetry.latest(kind, assemblyOwnerText(request), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'LATEST'))
        .get('/assembly/status', ({ request, context }) => {
          return this.telemetry.status(kind, assemblyOwnerText(request), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'STATUS'))
        .get('/assembly/history', ({ request, context }) => {
          const query = searchParamsOf(request)
          // Kotlin 的读取顺序由委托属性的**求值点**决定：
          // `to`（读 → parse）→ `from`（读 → parse）→ `propertyId`（读）→ `limit`（读+转换）。
          // 实测 `?to=bad&propertyId=a&propertyId=b` 是 500（parse 先撞），
          // 而 `?limit=abc&propertyId=a&propertyId=b` 先报 propertyId 格式错误。
          const window = telemetryWindow(query, HISTORY_WINDOW_MILLIS)
          return this.telemetry.history(kind, assemblyOwnerText(request), visitTenantIdOf(context), {
            ...window,
            limit: ktorIntOrNull(query, 'limit'),
            propertyId: ktorTextOrNull(query, 'propertyId'),
          })
        }, assemblyDetailOf(kind, 'HISTORY'))
        .get('/assembly/history-page', ({ request, context }) => {
          const query = searchParamsOf(request)
          // 顺序：`to`/`from` 读+parse → `pageNo` → `pageSize` → `propertyKey`。
          // 实测 `?propertyKey=a&propertyKey=b&pageNo=abc` → pageNo 格式错误；
          // `?propertyKey=a&propertyKey=b&from=a` → 500（parse 先撞）。
          const window = telemetryWindow(query, DEFAULT_WINDOW_MILLIS)
          return this.telemetry.historyPage(kind, assemblyOwnerText(request), visitTenantIdOf(context), {
            ...window,
            pageNo: ktorIntOrNull(query, 'pageNo'),
            pageSize: ktorIntOrNull(query, 'pageSize'),
            propertyKey: ktorTextOrNull(query, 'propertyKey'),
          })
        }, assemblyDetailOf(kind, 'HISTORY_PAGE'))
        .get('/assembly/statistics', ({ request, context }) => {
          const query = searchParamsOf(request)
          return this.telemetry.statistics(kind, assemblyOwnerText(request), visitTenantIdOf(context), {
            ...telemetryWindow(query, DEFAULT_WINDOW_MILLIS),
          })
        }, assemblyDetailOf(kind, 'STATISTICS'))
        .get('/assembly/statistics/buckets', ({ request, context }) => {
          const query = searchParamsOf(request)
          // Kotlin 的顺序：
          //   `to`/`from` 读+parse → `propertyId ?: throw "propertyId 不能为空"`
          //   → `bucketMillis ?: 60_000`（Long 转换）→ service 内
          //   「范围 → 桶宽范围 → owner() → propertyId.nodeId()」。
          // 实测 `?bucketMillis=abc`（无 propertyId）先报 `propertyId 不能为空`；
          // `?propertyId=abc&bucketMillis=abc` 报参数格式错误；
          // `?propertyId=abc&bucketMillis=999` 报分桶宽度（范围先于 nodeId）。
          const window = telemetryWindow(query, DEFAULT_WINDOW_MILLIS)
          const propertyId = ktorTextOrNull(query, 'propertyId')
          const bucketMillis = propertyId === null ? null : ktorLongTextOrNull(query, 'bucketMillis')
          return this.telemetry.bucketStatistics(kind, assemblyOwnerText(request), visitTenantIdOf(context), {
            ...window,
            propertyId,
            bucketMillis,
          })
        }, assemblyDetailOf(kind, 'BUCKET_STATISTICS'))
        .get('/assembly/events', ({ request, context }) => {
          const query = searchParamsOf(request)
          return this.telemetry.events(
            kind,
            assemblyOwnerText(request),
            visitTenantIdOf(context),
            ktorTextOrNull(query, 'after'),
          )
        }, assemblyDetailOf(kind, 'EVENTS'))
        .get('/assembly/operations', ({ request, context }) => {
          return this.telemetry.operations(kind, assemblyOwnerText(request), visitTenantIdOf(context))
        }, assemblyDetailOf(kind, 'OPERATIONS'))
    return app })
  }
}

// ------------------------------------------------------------------ 组件身份

/**
 * 下面两个类是**薄壳**：`routeKey` 是单个字符串（{@link ApiController} 的契约），
 * 而本模块要挂两个前缀（`/iot/device` 与 `/iot/product`），所以身份必须分开声明。
 * 路由行为一个字都不重复 —— 两份 `routeApp` 由 {@link AssemblyRoutes} 一次建好，
 * 这里各自认领其中一个。与 `system-message` 的 `NotifyMessageAliasController`
 * 同一处置（那里是别名前缀，这里是产品/设备两个 kind）。
 *
 * 两个 `routeKey` 与 `AssetController` 的产品/设备路由**共享基址**：
 * `routeAppsOf` 只在「同一个 (方法, 路径) 被两侧同时声明」时才报错，
 * 子路径互不重叠（`/assembly/**` vs `/page|/get|/create|…`）即可共存。
 */
@Single(ApiController)
export class AssemblyDeviceController extends ApiController {
  readonly routeKey = DEVICE_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(AssemblyRoutes) routes: AssemblyRoutes) {
    super()
    this.routeApp = routes.deviceHttpPlugin
  }
}

@Single(ApiController)
export class AssemblyProductController extends ApiController {
  readonly routeKey = PRODUCT_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(AssemblyRoutes) routes: AssemblyRoutes) {
    super()
    this.routeApp = routes.productHttpPlugin
  }
}

// -------------------------------------------------------------------- helper

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * `to` / `from` 的 Ktor 绑定 + JDK `Instant.parse`（顺序就是 Kotlin 的求值顺序）。
 *
 * 关键在于「先读 `to` 再读 `from`」：`?to=a&to=b&from=a&from=b` 在 JVM 上报的是
 * `to`（委托在 `end` 那一行先被读），而不是 `from`。解析失败抛**普通 `Error`**，
 * 由旧协议适配器归一成 500 信封（Kotlin 侧是 `DateTimeParseException`）。
 */
function telemetryWindow(
  query: URLSearchParams,
  defaultWindowMillis: number,
): { readonly startMillis: number; readonly endMillis: number } {
  const to = ktorTextOrNull(query, 'to')
  const endMillis = to === null ? Date.now() : instantMillisOf(to)
  const from = ktorTextOrNull(query, 'from')
  const startMillis = from === null ? endMillis - defaultWindowMillis : instantMillisOf(from)
  return { startMillis, endMillis }
}

/** `Instant.parse(text)`；失败是普通 `Error`（JVM 上是 `DateTimeParseException`）。 */
function instantMillisOf(text: string): number {
  const millis = instantMillisOrNull(text)
  if (millis === null) throw new Error('Instant.parse 失败')
  return millis
}

/** Kotlin `call.request.origin` + `uri.substringBefore("/description")` 的等价物。 */
function baseUrlOf(request: Request): string {
  const url = new URL(request.url)
  const path = url.pathname.split('/description')[0] ?? url.pathname
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '')
  return `${proto}://${host}${path}`
}

/** 路径段（去 API_PREFIX 后），自行 decode：Bun 下 `%2F` 不解码。 */
function segmentOf(request: Request, index: number): string {
  const raw = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** 必填路径段：Kotlin `requireNotNull(call.parameters["key"])` 的对应物。 */
function requiredSegment(request: Request, index: number, name: string): string {
  const value = segmentOf(request, index)
  if (value.length === 0) throw platformError('validation', `请求参数 ${name} 不能为空`)
  return value
}

/**
 * 读**可空**的任意 JSON 值（对齐 Kotlin `call.receiveNullable<Any>()`）。
 *
 * 与 {@link receiveAnyJson} 的唯一区别：**空体合法，返回 `null`**。动作端点用它，
 * 因为无参动作的调用方不会为了「没有入参」而造一个 `{}`；把空体判成 400
 * 会让「调用无参动作」变成一个必须知道内情的用法。
 * Content-Type 仍要判：`text/plain` 上带着 JSON 是客户端 bug，静默放过只会更难查。
 */
function receiveNullableJson(raw: string, contentType: string | null): unknown {
  if (raw.trim().length === 0) return null
  return receiveAnyJson(raw, contentType)
}

/** SSE 心跳间隔与单批上限，取 Kotlin 的两个字面量（`delay(1000)` / `200`）。 */
const EVENT_STREAM_INTERVAL_MILLIS = 1000
const EVENT_STREAM_BATCH = 200

/**
 * `GET /thing/events/{key}` 的流本体。
 *
 * 报文格式（`id:` + `data:` + 空行）是 SSE 规范；`data` 只发事件的 `data` 字段
 * （Kotlin `mapper.writeValueAsString(event.data)`），不是整条 `AssemblyEventView`。
 *
 * 三个必须幂等的出口：消费方 `cancel()`、拉取失败、宿主关闭。`controller.close()`
 * 第二次会抛 `Invalid state`，而那种抛错发生在响应结束之后、不在任何请求调用栈里，
 * 表现为「进程带着一个未捕获异常退出」，所以每一条都过 `finish()`。
 *
 * 导出**只为同包测试**（`backend/tests/events-endpoint.test.ts`）：流的三条出口
 * 全靠定时器与 `controller` 状态，不导出就只能靠真实 HTTP + 真实数据库去观察，
 * 而「cancel 后定时器还在跑」这种泄漏恰恰是最难在集成层看到的。
 */
export function eventStream(
  telemetry: TelemetryQueryService,
  kind: 'device' | 'product',
  id: string,
  tenantId: string | null,
  key: string,
  initialCursor: string,
): Response {
  const encoder = new TextEncoder()
  let timer: ReturnType<typeof setInterval> | null = null
  let finished = false
  let running = false
  const stopTimer = (): void => {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const finish = (): void => {
        if (finished) return
        finished = true
        stopTimer()
        controller.close()
      }
      let cursor = initialCursor
      const tick = async (): Promise<void> => {
        // 一次 tick 没跑完就不发第二次：Kotlin 的 `while` 是顺序 await 的。
        if (finished || running) return
        running = true
        let batch: readonly AssemblyEventView[]
        try {
          batch = await telemetry.events(kind, id, tenantId, cursor)
        } catch (error) {
          if (!finished) {
            controller.enqueue(encoder.encode(`event: error\ndata: ${stringifyJsonPreservingNumbers({
              message: error instanceof Error ? error.message : String(error),
            })}\n\n`))
            finish()
          }
          return
        } finally {
          running = false
        }
        // 取数据是一次 await：这期间消费方可能已经 cancel()。
        if (finished) return
        if (batch.length === 0) {
          controller.enqueue(encoder.encode(': heartbeat\n\n'))
          return
        }
        let payload = ''
        for (const event of batch) {
          // 游标**先**推进：Kotlin 的 `cursor = event.id` 在过滤前，
          // 于是不匹配的事件被跳过但不会被重放。
          cursor = event.id
          if (event.key !== key) continue
          payload += `id: ${event.id}\ndata: ${stringifyJsonPreservingNumbers(event.data)}\n\n`
        }
        if (payload.length > 0) controller.enqueue(encoder.encode(payload))
      }
      // 首帧同步跑：Kotlin 进循环第一件事就是拉一批，不是先等 1 秒。
      void tick()
      // `tick()` 可能已经把流关掉（首帧就报错），那时**不能再装定时器** ——
      // 装了就会对着已关闭的 controller 反复 `enqueue`。
      if (!finished) timer = setInterval(() => void tick(), EVENT_STREAM_INTERVAL_MILLIS)
    },
    cancel() {
      finished = true
      stopTimer()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      // 关掉三层缓冲：任何一层留着，事件都会被攒到连接结束才到前端。
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}

/**
 * 从操作记录的 `result` 里取动作输出（Kotlin `ActionResult.outputs` 的三条选取规则）。
 *
 * `result` 是 `unknown`：它来自 `iot_operation.result` 的 JSON 列，可能是
 * `{ outputs: [...] }`、`null`，也可能是采集侧写的别的形状。判据只认「有 outputs 数组」，
 * 其余一律当「没有输出」返回 `null` —— 不抛错，因为「动作执行成功但没有输出」是正常情况。
 */
export function actionOutputOf(result: unknown): unknown {
  if (result === null || typeof result !== 'object') return null
  const outputs = (result as { outputs?: unknown }).outputs
  if (!Array.isArray(outputs) || outputs.length === 0) return null
  return outputs.length === 1 ? outputs[0] : outputs
}

/**
 * 读**任意** JSON 值（对齐 Kotlin `call.receive<Any>()`）。
 *
 * 不能用平台层的 `receiveJsonBody`：它显式拒绝非对象顶层（`42` / `"ON"` / `true` 全是 400），
 * 而 `PUT /thing/properties/{key}` 的请求体**就是**那个属性的值本身。
 * Content-Type 判据与平台层保持一致（只认 `application/json`，忽略 `;charset=`）。
 */
export function receiveAnyJson(raw: string, contentType: string | null): unknown {
  const mediaType = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (mediaType !== 'application/json' || raw.trim().length === 0) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  try {
    return parseJsonPreservingNumbers(raw)
  } catch {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
}

/** 把请求体旁表里的越界整数原文重新挂到新的 JSON 值位。 */
function preserveUnsafeInteger(
  parent: Readonly<Record<string, unknown>>,
  field: string,
  value: unknown,
): unknown {
  if (typeof value !== 'number') return value
  const exact = exactIntegerTextAt(parent, field)
  return exact === undefined ? value : rawJsonNumber(exact) ?? value
}

/**
 * 把任意值包成 `application/json` 响应。
 *
 * Kotlin 的 `markRawResponse()` + `respondRaw(value)` 是「响应体就是那个值本身」，
 * 不套统一信封。这里必须原样序列化：`0` / `false` / `""` 都是**合法**读到的值，
 * 走平台信封会被 `if (!body)` 之类的判断当成空响应。
 */
export function jsonResponse(value: unknown): Response {
  const text = stringifyJsonPreservingNumbers(value ?? null)
  const headers = new Headers({ 'content-type': 'application/json' })
  // `content-length` 必须由生产者写：适配器的 HEAD 分支会把正文换成 `null`，
  // 那之后运行时量不到长度、直接发 `0`（实测 `Bun.serve`）。修前
  // `HEAD /iot/device/assembly/thing/properties/<key>` 说「正文 0 字节」而 GET 有内容。
  headers.set('content-length', String(new TextEncoder().encode(text).byteLength))
  return new Response(text, { status: 200, headers })
}

/**
 * Kotlin `DeviceOperationInput` 的反序列化。
 *
 * 四个字段的判定逐条对齐 `call.receive<DeviceOperationInput>()`（实测消融，`:48099`）：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `{}` / 缺任一字段 / 任一为 `null` | 400 `请求体缺失、格式错误或 Content-Type 不受支持` |
 * | `requestKey: 1` / `key: true` | **接受**，按 `String.valueOf` 转文本 |
 * | `expectedRevision: 9`（数字） | 接受，转 `"9"` |
 * | `key: ""`（空串） | 接受 —— 空点位键由业务层判「不存在或不可写」，不是参数错 |
 * | `value` | 任意 JSON（可缺席、可 `null`） |
 *
 * 「空串不是参数错误」这条容易写成必填校验：修前这里拒 `""`，于是 JVM 上回
 * 200 + `state: REJECTED`（一条操作记录）的请求在 TS 上变成 400。
 */
export function operationInputOf(body: Readonly<Record<string, unknown>>): AssemblyOperationInput {
  return {
    requestKey: requiredBodyText(body, 'requestKey'),
    expectedRevision: requiredBodyText(body, 'expectedRevision'),
    key: requiredBodyText(body, 'key'),
    value: preserveUnsafeInteger(body, 'value', body.value),
  }
}

/**
 * Kotlin `AssemblyConfiguration` 的反序列化。
 *
 * 这一层**不是**「必填字段检查」，是把 JSON 读成那个 `data class`。逐字段消融实测
 * （`:48099`，`/tmp/ablate*.py`，每组只改一个键）得到的规则写在
 * `./assembly-parameters.ts` 的文件头；这里只落实三条与修前不同的：
 *
 * 1. **只有 `expectedRevision` 是必填的**（其余五个 `List` 有 `emptyList()` 默认值、
 *    `enabled` 有 `false`、四个引用字段有 `null`）。修前把 `components` 之类当必填，
 *    于是 `PUT {"expectedRevision":"0"}` 在 JVM 上是 200、在 TS 上是 400。
 * 2. **嵌套元素要递归判**（`components[0].key` 缺失是 400，`components=[null]` 也是）。
 *    修前直接把 `body.components` 原样透传，元素形状错要到 service 里才炸成 500。
 * 3. **`enabled` 走 Jackson 的布尔判据**（`"true"` / `1` 收，`""` / `1.5` 是 400）。
 *    修前 `body.enabled === true` 会把 `"true"` 静默当成 `false`。
 */
function configurationOf(body: Readonly<Record<string, unknown>>, origin: OriginalSlots): AssemblyConfiguration {
  return {
    expectedRevision: requiredBodyText(body, 'expectedRevision'),
    modelId: optionalBodyText(body, 'modelId'),
    productId: optionalBodyText(body, 'productId'),
    connectionId: optionalBodyText(body, 'connectionId'),
    components: [...bodyArrayOf(body, 'components', (raw) => componentOf(raw, origin))],
    connections: [...bodyArrayOf(body, 'connections', (raw) => connectionOf(raw, origin))],
    properties: [...bodyArrayOf(body, 'properties', (raw) => propertyOf(raw, origin))],
    actions: [...bodyArrayOf(body, 'actions', (raw) => actionOf(raw, origin))],
    events: [...bodyArrayOf(body, 'events', (raw) => eventOf(raw, origin))],
    enabled: bodyBool(body, 'enabled', false),
    protocol: protocolOf(optionalBodyObject(body, 'protocol'), origin),
    // 私有能力：Kotlin 契约里没有这一格（它是本仓新增的能力），所以不走 Jackson 那套
    // 「非空/可空 String」判据，而是**整体按 JSON 文本**收：可以是字符串（前端原样回传），
    // 也可以是对象（外部脚本直接写结构）。两路都归一成文本，与列的类型一致。
    privateModel: privateModelOf(body),
  }
}

/**
 * `privateModel`：字符串原样、对象序列化、其余（数字/布尔/数组/null）当「没有」。
 *
 * 为什么不拒：这一格是可选增量，老前端与第三方脚本根本不会带它；把它写成
 * 「形状不对就 400」会让一次装配保存因为一个可选字段整体失败。
 * 真正的形状问题（键不合法、与本体重名）由 `AssemblyWriteService` 报出，
 * 那里的文案能指向具体属性名，比一句「请求体格式错误」有用得多。
 */
function privateModelOf(body: Readonly<Record<string, unknown>>): string | null {
  const value = body.privateModel
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length === 0 ? null : trimmed
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return Object.keys(value as Record<string, unknown>).length === 0
      ? null
      : stringifyJsonPreservingNumbers(value)
  }
  return null
}

/**
 * `ComponentConfiguration`：`key` / `instanceKey` / `title` / `modelId` 非空，
 * `id` / `catalogId` / `protocol` / `connectionId` 可空（实测缺了都是 200）。
 */
function componentOf(raw: unknown, origin: OriginalSlots): ComponentInstance {
  const value = bodyElement(raw)
  return {
    ...optionalTextField(value, 'id'),
    catalogId: optionalBodyText(value, 'catalogId'),
    key: requiredBodyText(value, 'key'),
    instanceKey: requiredBodyText(value, 'instanceKey'),
    title: requiredBodyText(value, 'title'),
    modelId: requiredBodyText(value, 'modelId'),
    protocol: protocolOf(optionalBodyObject(value, 'protocol'), origin),
    connectionId: optionalBodyText(value, 'connectionId'),
  } as ComponentInstance
}

/**
 * `ConnectionConfiguration`：`name` / `driverId` / `protocolCode` / `connectionString`
 * 非空；`timeoutMillis` / `intervalMillis` / `enabled` 的 Kotlin 默认值分别是
 * `5000` / `5000` / `true`（`AssemblyModels.kt` 的合成默认构造器，字节码里是
 * 两个 `ldc2_w 5000L` 与 `iconst_1`）。
 */
export function connectionOf(raw: unknown, origin: OriginalSlots): ConnectionConfiguration {
  const value = bodyElement(raw)
  return {
    ...optionalTextField(value, 'id'),
    name: requiredBodyText(value, 'name'),
    driverId: requiredBodyText(value, 'driverId'),
    protocolCode: requiredBodyText(value, 'protocolCode'),
    connectionString: requiredBodyText(value, 'connectionString'),
    timeoutMillis: bodyInteger(value, 'timeoutMillis', 5000),
    intervalMillis: bodyInteger(value, 'intervalMillis', 5000),
    enabled: bodyBool(value, 'enabled', true),
  }
}

/**
 * `PropertyConfiguration`：`key` / `connectionId` 非空；**`pointType` 与 `parameters`
 * 有默认值**（`"NUMERIC"` / `emptyMap()`）—— 静态读字节码时那两个位置确实有
 * `checkNotNullParameter`，但实测缺键是 200：有默认值时 Jackson 走的是另一个
 * 构造器，那条检查只证明「传进去的值不能是 null」。
 */
export function propertyOf(raw: unknown, origin: OriginalSlots): PropertyConfiguration {
  const value = bodyElement(raw)
  return {
    ...optionalTextField(value, 'id'),
    ...optionalTextField(value, 'readAddress'),
    ...optionalTextField(value, 'writeAddress'),
    key: requiredBodyText(value, 'key'),
    connectionId: requiredBodyText(value, 'connectionId'),
    scale: bodyDouble(value, 'scale', 1),
    offset: bodyDouble(value, 'offset', 0),
    quadratic: bodyDouble(value, 'quadratic', 0),
    pointType: optionalBodyText(value, 'pointType') ?? 'NUMERIC',
    parameters: optionalMapOf(value, 'parameters'),
    historyPrecision: optionalDoubleOf(value, 'historyPrecision'),
  }
}

/**
 * 一次 `JSON.parse` 同时交回「值」与「整数原文索引」。
 *
 * `receiveJsonBody` 自己也会 parse 一遍，但它交回的只是值；而索引的键必须是**同一份**
 * 对象树（`WeakMap` 按引用比较）。所以这里直接走 `JSON.parse` + reviver，
 * 形状判据与平台层逐条对齐（Content-Type、空体、非对象顶层都 400 同一句）。
 */
export function receiveIndexedBody(
  raw: string,
  contentType: string | null,
): { readonly body: Readonly<Record<string, unknown>>; readonly origin: OriginalSlots } {
  // 前置三档（Content-Type / 空体 / 非对象顶层）交给平台层判：文案与 Jackson 完全一致。
  receiveJsonBody(raw, contentType)
  // 一次解析同时拿「值」与「每个数字 token 的原文」：两棵独立的树会让 WeakMap 对不上。
  const { value, sources } = parseJsonWithNumberSources(raw)
  // `receiveJsonBody` 已经保证是对象（不是数组、不是标量）。
  return { body: value as Readonly<Record<string, unknown>>, origin: sources }
}

/**
 * 请求体里哪些位置是**整数字面量**（`1` / `-3`，而不是 `1.0` / `1e0`）。
 *
 * ## 为什么需要它
 *
 * `JSON.parse('1.0')` 与 `JSON.parse('1')` 都是 `number 1`，而 Jackson 把前者读成
 * `DoubleNode`、后者读成 `IntNode`。枚举位置只有后者能按序号解析 —— 实测（`:48099`）
 * `{"kind": 1}` 通过、`{"kind": 1.0}` 是 400。这个差别在「值」的层面**看不见**。
 *
 * ## 做法：`JSON.parse` 的 reviver 第三参 `{ source }`
 *
 * ES2025 给 reviver 加了 `context.source`（该值在输入里的原始文本），Bun 与 Node
 * 都已实现（实测都给出 `"1"` / `"1.0"` / `"1e0"`）。
 *
 * **必须与 `receiveJsonBody` 共用同一次 `JSON.parse`**：两次解析出来的对象是两个
 * 不同的引用，`WeakMap` 的键对不上（修这一版时踩过：索引非空但永远查不到）。
 * 所以 `receiveJsonBodyIndexed()` 一次解析、同时交回「值」和「原文索引」。
 *
 * ## reviver 的两个性质（实测，Bun 与 Node 一致）
 *
 * 1. **自底向上**，且返回的值就是最终结果里的那个对象（含嵌套对象都是同一引用）；
 * 2. **`this` 是重建后的父容器** —— 数组/对象的形态都能看到。
 *
 * 于是「父容器 → { 槽位 → 原文 }」可以照实记：对象槽位是键名，数组槽位是下标。
 * 同一字段出现在不同层级（`steps[0].kind` 与 `condition.kind`）各记各的。
 */
/**
 * 装配写侧的**原文索引**：`父容器 → 槽位 → JSON 数字原文`。
 *
 * 现在直接复用平台层的 {@link NumberSources}（`parseJsonWithNumberSources` 一次解析
 * 同时交回「值」和「索引」）。早先这里是自己 `JSON.parse` 一份 —— 那会得到**两棵
 * 不同的树**，`WeakMap` 的键永远对不上，19 位主键原文也就拿不到。
 *
 * 索引记的是**每一个**数字 token，不只 19 位：枚举序号要区分 `1`（`IntNode`）与
 * `1.0`（`DoubleNode`），而两者在值上是同一个 `number`。
 */
export type OriginalSlots = NumberSources

/** 沿「父容器 + 槽位」取一次原文；不是数字或形态不符就 `undefined`。 */
export function sourceAt(origin: OriginalSlots | undefined, parent: unknown, slot: string): string | undefined {
  if (origin === undefined || parent === null || typeof parent !== 'object') {
    return undefined
  }
  if (origin.arrays.has(parent) && !/^\d+$/.test(slot)) {
    return undefined
  }
  return origin.slots.get(parent)?.get(slot)
}

/**
 * Kotlin/Jackson 的**枚举**入参：既认常量名，也认**序号**与序号文本。
 *
 * `call.receive<T>()` 里枚举位置走 Jackson 的 `EnumDeserializer`，它有三种输入形态
 * （`:48099` 逐条实测，`ActionStep.kind` 与 `EventCondition.operator` 表现一致）：
 *
 * | 提交 | JVM |
 * | --- | --- |
 * | `"WRITE"`（常量名，**大小写敏感**）| 通过 |
 * | `"write"` / `"READ"`（拼错或大小写不对）| 400 `请求体缺失…` |
 * | `0` / `1` / `2`（序号，从 0 起）| 通过 —— `kind: 1` 就是 `WAIT` |
 * | `"1"`（序号的文本形态）| 通过 |
 * | `1.0`（小数）| 400 |
 * | 序号越界（`kind: 3`、`operator: 6`、`-1`）| 400 |
 *
 * 修前这里只做 `as ActionStep['kind']` 的断言，于是 `"write"`、`"READ"` 这类
 * 非法值被原样存进库；反过来 `kind: 1` 这种 JVM 认得的写法会被拒成 400 —— 两个方向
 * 都错，而且前端导出的 JSON 里确实出现过 `"kind": 1` 的旧数据。
 */
function enumOf<T extends string>(
  body: Readonly<Record<string, unknown>>,
  field: string,
  values: readonly T[],
  origin: OriginalSlots,
): T {
  const raw = body[field]
  if (raw === undefined || raw === null) {
    throw assemblyBodyShapeError()
  }
  // 常量名：Jackson 精确匹配（不做大小写折叠）。
  if (typeof raw === 'string') {
    const named = values.find((value) => value === raw)
    if (named !== undefined) return named
    // 序号的文本形态。实测：`"1"` 认、`"01"` 认、`"+1"` **不认** —— 因为 Jackson 先走
    // `Enum.valueOf`（失败）再走 `_parseInt`，后者是 `Integer.parseInt` 但不接受正号
    // （`EnumDeserializer._parseInt` 只判 `'-'` 与数字）。所以正则里没有 `+`。
    const index = /^-?\d+$/.test(raw) ? Number(raw) : null
    if (index !== null && Number.isInteger(index) && index >= 0 && index < values.length) {
      return values[index]!
    }
    throw assemblyBodyShapeError()
  }
  // 序号（`0` / `1` / …）：**JSON 里写 `1.0` 也不算整数**。
  //
  // JS 的 `1.0` 与 `1` 是同一个值，看不出差别；Jackson 那边分得很清：`1` 是
  // `IntNode`（走 `_fromInteger` → 序号），`1.0` 是 `DoubleNode`（走
  // `_fromFloat` → 只在 `ACCEPT_FLOAT_AS_INT` 打开时才收，这里没开 → 400）。
  // 所以不能只看 `Number.isInteger` —— 只有请求体的**原文**能区分这两者。
  const source = sourceAt(origin, body, field)
  if (source === undefined || !/^-?(0|[1-9]\d*)$/.test(source)) {
    throw assemblyBodyShapeError()
  }
  if (typeof raw !== 'number' || raw < 0 || raw >= values.length) {
    throw assemblyBodyShapeError()
  }
  return values[raw]!
}

/**
 * `ActionStep.kind` —— 枚举 `site.addzero.iot.runtime.ActionStepKind`
 * （反编译 `device-runtime-jvm.jar` 确认只有三个常量）：`WRITE` / `WAIT` / `DELAY`。
 *
 * 大小写敏感：实测 `"write"` 与 `"READ"` 在 JVM 上都是
 * `请求体缺失、格式错误或 Content-Type 不受支持`（Jackson 认不出枚举值），
 * 修前这里只做 `as ActionStep['kind']` 的类型断言，于是非法值一路存进库。
 */
/** 顺序即枚举序号（`ActionStepKind` 的声明顺序）。 */
const ACTION_STEP_KINDS = ['WRITE', 'WAIT', 'DELAY'] as const

function actionStepKindOf(step: Readonly<Record<string, unknown>>, origin: OriginalSlots): ActionStep['kind'] {
  return enumOf(step, 'kind', ACTION_STEP_KINDS, origin)
}

/** `ActionBinding`：只有 `key` 非空，其余全是默认值。 */
export function actionOf(raw: unknown, origin: OriginalSlots): ActionBinding {
  const value = bodyElement(raw)
  return {
    ...optionalTextField(value, 'connectionId'),
    ...optionalTextField(value, 'objectAddress'),
    ...optionalTextField(value, 'methodAddress'),
    key: requiredBodyText(value, 'key'),
    argumentKeys: stringArrayOf(value, 'argumentKeys'),
    steps: [...bodyArrayOf(value, 'steps', (step) => {
      const item = bodyElement(step)
      return {
        ...optionalTextField(item, 'propertyKey'),
        ...optionalTextField(item, 'inputKey'),
        kind: actionStepKindOf(item, origin),
        // `value: Any?`（Kotlin 侧可空）：缺键与 `null` 都是 `null`，不做类型收窄。
        value: preserveUnsafeInteger(item, 'value', item.value),
        timeoutMillis: bodyInteger(item, 'timeoutMillis', 0),
        delayMillis: bodyInteger(item, 'delayMillis', 0),
      }
    })],
  }
}

/**
 * `EventBinding`：`key` 与 `subscription.address` 非空；`subscription.fields`
 * **有默认值**（实测缺了是 200），`condition` / `intervalMillis`（默认 1000）也有。
 */
export function eventOf(raw: unknown, origin: OriginalSlots): EventBinding {
  const value = bodyElement(raw)
  const subscription = optionalBodyObject(value, 'subscription')
  const condition = conditionOf(optionalBodyObject(value, 'condition'), origin)
  return {
    ...optionalTextField(value, 'connectionId'),
    key: requiredBodyText(value, 'key'),
    // `subscription` / `condition` 是 `?:`（可选而非可空）：没给就**不带这个键**，
    // 不给 `undefined` —— 仓库开着 `exactOptionalPropertyTypes`。
    ...(subscription === null
      ? {}
      : {
        subscription: {
          address: requiredBodyText(subscription, 'address'),
          fields: stringArrayOf(subscription, 'fields'),
          ...(subscription.eventTypes === undefined || subscription.eventTypes === null
            ? {}
            : { eventTypes: stringArrayOf(subscription, 'eventTypes') }),
        },
      }),
    ...(condition === undefined ? {} : { condition }),
    // Kotlin `EventBinding.intervalMillis: Long = 1000`。缺键必须落 1000；写成 0 会
    // 在保存后的完整计划编译里被 `事件观察周期不合法` 拒掉，与 JVM 的保存语义分叉。
    intervalMillis: bodyInteger(value, 'intervalMillis', 1000),
  }
}

/** `AssemblyProtocolConfiguration`：`driverId` / `protocolCode` 非空，`properties` 有默认值。 */
function protocolOf(raw: Readonly<Record<string, unknown>> | null, origin: OriginalSlots): ComponentProtocol | null {
  if (raw === null) {
    return null
  }
  return {
    driverId: requiredBodyText(raw, 'driverId'),
    protocolCode: requiredBodyText(raw, 'protocolCode'),
    properties: [...bodyArrayOf(raw, 'properties', (point) => {
      const item = bodyElement(point)
      return {
        ...optionalTextField(item, 'readAddress'),
        ...optionalTextField(item, 'writeAddress'),
        key: requiredBodyText(item, 'key'),
        scale: bodyDouble(item, 'scale', 1),
        offset: bodyDouble(item, 'offset', 0),
      }
    })],
  }
}

/**
 * `EventBinding.condition` —— `EventCondition(propertyKey, operator, value)`。
 *
 * **三个字段全是非空**（实测消融，`:48099`）：缺任一个都是
 * `请求体缺失、格式错误或 Content-Type 不受支持`。修前这里给前两个默认 `''`，
 * 于是「缺 `operator`」被静默当成空串存下去，装配页显示一个永远不成立的告警条件。
 *
 * `operator` 的类型是枚举 `site.addzero.iot.runtime.ConditionOperator`
 * （反编译 `device-runtime-jvm.jar` 确认六个常量）：
 * `EQUAL` / `NOT_EQUAL` / `GREATER` / `GREATER_EQUAL` / `LESS` / `LESS_EQUAL`。
 * 大小写敏感：实测 `"equal"` 是 400 `请求体缺失…`（Jackson 认不出枚举值）。
 *
 * `value: Any` 非空但**不限类型**（`0` / `false` / `""` 都合法）。
 */
function conditionOf(raw: Readonly<Record<string, unknown>> | null, origin: OriginalSlots): EventBinding['condition'] {
  if (raw === null) {
    return undefined
  }
  const propertyKey = requiredBodyText(raw, 'propertyKey')
  // 操作符集合只定义在 shared/event-binding：顺序即 `ConditionOperator` 的枚举序号，
  // 它与 JVM 反编译出的声明顺序一致，也与运行期比较分支共用同一份。
  const operator = enumOf(raw, 'operator', EVENT_CONDITION_OPERATORS, origin)
  // `value` 是 `Any`（非空）：缺键与 `null` 都是 400，但 `0` / `false` / `""` 合法。
  if (!Object.hasOwn(raw, 'value') || raw.value === null || raw.value === undefined) {
    throw assemblyBodyShapeError()
  }
  // 超过安全整数范围的裸数字 token 在 `JSON.parse` 时已经被舍入；旁表里还留着
  // 原文。阈值写成 `9007199254740993` 时若直接用 `raw.value`，会静默变成
  // `9007199254740992` —— 比较永远偏一位，落库后再读回也无法恢复。
  //
  // 这里用 `JSON.rawJSON` 标记承载原文：它序列化时写出数字字面量（不是字符串），
  // 因而接口上的 `value: Any` 类型不变；读回 JSON 列时同一标记会被保真解析重建，
  // 运行期比较则由 `condition-events.ts` 的 `jsonTokenText()` 取出原文。
  return {
    propertyKey,
    operator,
    value: preserveUnsafeInteger(raw, 'value', raw.value),
  }
}

/** `List<String>`：缺键 → `[]`；元素按 `String` 收（数字/布尔转文本，容器 400）。 */
function stringArrayOf(body: Readonly<Record<string, unknown>>, field: string): string[] {
  return [...bodyArrayOf(body, field, (element) => requiredBodyText({ value: element }, 'value'))]
}

/** `Map<String, Any>`：缺键 → `{}`；非对象 400。 */
function optionalMapOf(
  body: Readonly<Record<string, unknown>>,
  field: string,
): Record<string, unknown> {
  // 保留原对象身份：请求体解析把 19 位整数的原文记在父容器旁的 WeakMap 里，
  // 浅拷贝会换掉父容器，随后落库就只剩被 number 舍入的值。
  return (optionalBodyObject(body, field) ?? {}) as Record<string, unknown>
}

/** `Double?`：缺键与 `null` 都回 `null`；其余走 `bodyDouble` 的判据。 */
function optionalDoubleOf(
  body: Readonly<Record<string, unknown>>,
  field: string,
): number | null {
  return body[field] === undefined || body[field] === null
    ? null
    : bodyDouble(body, field, 0)
}

/** Kotlin `IotAssemblyController.toFlag()`：true / 1 / yes / on 为真，其余为假。 */
function queryFlagOf(value: string | null): boolean {
  switch (value?.trim().toLowerCase()) {
    case 'true':
    case '1':
    case 'yes':
    case 'on':
      return true
    default:
      return false
  }
}
