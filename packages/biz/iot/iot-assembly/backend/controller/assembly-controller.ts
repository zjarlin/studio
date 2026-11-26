/**
 * 装配工作台（`/iot/{device,product}/assembly`）的旧协议路由。
 *
 * Kotlin 侧由 `IotAssemblyController.install(parent, kind)` 挂在两个既有聚合
 * 控制器之下，所以这里登记两个 `RouteApp`，`routeKey` 与 `AssetController` 的
 * `/iot/device` / `/iot/product` **相同** —— `LegacyHttpApplication` 会把同一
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
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import type { AssemblyConfiguration, AssemblyEventView, AssemblyOperationInput } from '../../shared/index.ts'
import { businessError } from '@zjarlin/system-api/backend'
import { visibleDrivers } from '../driver-catalog.ts'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { EffectiveModelService } from '../service/effective-model-service.ts'
import { TelemetryQueryService } from '../service/telemetry-query-service.ts'
import { AssemblyWriteService } from '../service/assembly-write-service.ts'
import { OperationExecutionService } from '../service/operation-execution-service.ts'
import { ThingDescriptionService } from '../service/thing-description-service.ts'

const DEVICE_ROUTE_KEY = '/iot/device'
const PRODUCT_ROUTE_KEY = '/iot/product'
/** Kotlin `IotAssemblyController` 的 `/models` 默认值（组件库那份是 500）。 */
const DEFAULT_MODEL_LIMIT = 1000

@Single()
export class AssemblyRoutes {
  readonly deviceRouteApp: RouteApp<HttpContext>
  readonly productRouteApp: RouteApp<HttpContext>

  constructor(
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
    @inject(ComponentCatalogService) private readonly catalog: ComponentCatalogService,
    @inject(EffectiveModelService) private readonly effective: EffectiveModelService,
    @inject(TelemetryQueryService) private readonly telemetry: TelemetryQueryService,
    @inject(AssemblyWriteService) private readonly write: AssemblyWriteService,
    @inject(OperationExecutionService) private readonly operations: OperationExecutionService,
    @inject(ThingDescriptionService) private readonly descriptions: ThingDescriptionService,
  ) {
    this.deviceRouteApp = this.define('device', DEVICE_ROUTE_KEY)
    this.productRouteApp = this.define('product', PRODUCT_ROUTE_KEY)
  }

  private define(kind: 'device' | 'product', routeKey: string): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(routeKey, (app: AnyElysia) => app
      .get('/assembly', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.views.view(kind, requiredId(request), visitTenantIdOf(context))
      })
      .put('/assembly', ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
        return this.write.save(
          kind,
          requiredId(request),
          configurationOf(body),
          visitTenantIdOf(context),
        )
      })
      // Kotlin `AssemblyWriter.stop()`：停用采集 + revision+1，回读完整视图。
      .post('/assembly/stop', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.write.stop(kind, requiredId(request), visitTenantIdOf(context))
      })
      // Kotlin `IotAssemblyController` 的 `/apply-product`：复制产品模板的设备装配。
      // 这里返回完整 AssemblyView，与 Kotlin 一致。
      .post('/assembly/apply-product', ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
        return this.write.applyProduct(
          kind,
          requiredId(request),
          {
            productId: requiredText(body, 'productId'),
            expectedRevision: requiredText(body, 'expectedRevision'),
          },
          visitTenantIdOf(context),
        )
      })
      .get('/assembly/models', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.catalog.models(
          query.get('keyword'),
          query.get('latestOnly') === 'true',
          optionalIntOf(query.get('limit')) ?? DEFAULT_MODEL_LIMIT,
          visitTenantIdOf(context),
        )
      })
      // Kotlin `IotAssemblyController` 的 POST/DELETE /models：租户级物模型库写侧。
      .post('/assembly/models', ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
        return this.catalog.publishModel(
          { key: requiredText(body, 'key'), document: requiredText(body, 'document') },
          visitTenantIdOf(context),
        )
      })
      .delete('/assembly/models/:modelId', ({ request, context }) => {
        requirePrincipalOf(context)
        // `/iot/device/assembly/models/<id>` → 去 API_PREFIX 后第 5 段。
        return this.catalog.removeModel(segmentOf(request, 5), visitTenantIdOf(context))
      })
      .get('/assembly/capabilities', ({ context }) => {
        requirePrincipalOf(context)
        return { drivers: visibleDrivers() }
      })
      // Kotlin `AssemblyReader.connections()`：租户级连接清单，不依赖 `id`。
      .get('/assembly/connections', ({ context }) => {
        requirePrincipalOf(context)
        return this.views.availableConnections(visitTenantIdOf(context))
      })
      // Kotlin `EffectiveModelService.document()`：本体 + 组件实例的能力并集。
      // document() 是异步的：必须 await 后再放进响应对象，否则 Elysia 序列化
      // 未兑现的 Promise 会得到 `{}`，接口返回空文档、页面统计恒为 0。
      .get('/assembly/effective-model', async ({ request, context }) => {
        requirePrincipalOf(context)
        return { document: await this.effective.document(kind, requiredId(request), visitTenantIdOf(context)) }
      })
      // Kotlin `IotThingDescriptionController`：设备 TD 下载（绕过统一信封）。
      .get('/assembly/description', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.descriptions.describe(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          baseUrlOf(request),
        )
      })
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
        requirePrincipalOf(context)
        // `/iot/{kind}/assembly/thing/properties/<key>` → 去 API_PREFIX 后第 6 段
        //（第 4 段是 `thing`、第 5 段是 `properties`）。
        const key = requiredSegment(request, 6, 'key')
        const samples = await this.telemetry.preview(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          null,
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
      }, { detail: { rawResponse: true } })
      .put('/assembly/thing/properties/:key', async ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const key = requiredSegment(request, 6, 'key')
        const value = receiveAnyJson(rawBody, request.headers.get('content-type'))
        const record = await this.operations.execute(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          'WRITE',
          {
            // Kotlin：`Idempotency-Key` 头缺省时现生成一个 UUID，**不**复用请求体里的值。
            requestKey: request.headers.get('idempotency-key') ?? crypto.randomUUID(),
            // Kotlin 用 `reader.get(owner).revision` 做乐观锁基准，而不是让客户端传。
            expectedRevision: (await this.views.view(kind, requiredId(request), visitTenantIdOf(context))).revision,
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
      }, { detail: { rawResponse: true } })
      // Kotlin `POST /thing/actions/{key}`：调用设备动作，把动作输出直接当响应体。
      //
      // 与 `POST /assembly/invoke` 的区别只有出口形状：那条返回完整操作记录（查历史用），
      // 这条返回**动作输出本身**（`respondRaw`），给详情页的按钮直接拿结果。
      // 输出选取照抄 Kotlin：只有一个输出就返回那个，多个返回数组，没有则 `null`
      //（Kotlin 的 `NullBody` 落到这里就是 JSON `null`）。
      .post('/assembly/thing/actions/:key', async ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const key = requiredSegment(request, 6, 'key')
        // `call.receiveNullable<Any>()`：**允许空体**（无参动作），空体给 `null`。
        const value = receiveNullableJson(rawBody, request.headers.get('content-type'))
        const record = await this.operations.execute(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          'INVOKE',
          {
            requestKey: request.headers.get('idempotency-key') ?? crypto.randomUUID(),
            expectedRevision: (await this.views.view(kind, requiredId(request), visitTenantIdOf(context))).revision,
            key,
            value,
          },
        )
        if (record.state !== 'SUCCEEDED') {
          throw businessError(409, `设备动作状态：${record.state}，操作记录：${record.id}`)
        }
        return jsonResponse(actionOutputOf(record.result))
      }, { detail: { rawResponse: true } })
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
        requirePrincipalOf(context)
        const key = requiredSegment(request, 6, 'key')
        const id = requiredId(request)
        const tenantId = visitTenantIdOf(context)
        // 绑定校验在开流**之前**做：`preview()` 之外的错误都该是普通 HTTP 错误。
        const view = await this.views.view(kind, id, tenantId)
        if (!view.configuration.events.some((item) => item.key === key)) {
          throw platformError('validation', '事件尚未绑定')
        }
        const query = searchParamsOf(request)
        const cursor = request.headers.get('last-event-id') ?? query.get('after') ?? '0'
        return eventStream(this.telemetry, kind, id, tenantId, key, cursor)
      }, { detail: { rawResponse: true } })
      // Kotlin `DeviceOperations.preview()`：按 component 选点的试读清单。
      .post('/assembly/read', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.telemetry.preview(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          searchParamsOf(request).get('component'),
        )
      })
      // Kotlin `DeviceOperations.execute()`：设备写属性 / 调用动作（带幂等与操作记录）。
      .post('/assembly/write', ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
        return this.operations.execute(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          'WRITE',
          operationInputOf(body),
        )
      })
      .post('/assembly/invoke', ({ request, context, rawBody }) => {
        requirePrincipalOf(context)
        const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
        return this.operations.execute(
          kind,
          requiredId(request),
          visitTenantIdOf(context),
          'INVOKE',
          operationInputOf(body),
        )
      })
      // 运行时只读：Kotlin `TelemetryQueries` + `OperationStore.history()`。
      .get('/assembly/latest', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.telemetry.latest(kind, requiredId(request), visitTenantIdOf(context))
      })
      .get('/assembly/status', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.telemetry.status(kind, requiredId(request), visitTenantIdOf(context))
      })
      .get('/assembly/history', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.telemetry.history(kind, requiredId(request), visitTenantIdOf(context), {
          from: query.get('from'),
          to: query.get('to'),
          propertyId: query.get('propertyId'),
          limit: optionalIntOf(query.get('limit')),
        })
      })
      .get('/assembly/history-page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.telemetry.historyPage(kind, requiredId(request), visitTenantIdOf(context), {
          from: query.get('from'),
          to: query.get('to'),
          pageNo: optionalIntOf(query.get('pageNo')),
          pageSize: optionalIntOf(query.get('pageSize')),
          propertyKey: query.get('propertyKey'),
        })
      })
      .get('/assembly/statistics', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.telemetry.statistics(kind, requiredId(request), visitTenantIdOf(context), {
          from: query.get('from'),
          to: query.get('to'),
        })
      })
      .get('/assembly/statistics/buckets', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.telemetry.bucketStatistics(kind, requiredId(request), visitTenantIdOf(context), {
          propertyId: query.get('propertyId'),
          from: query.get('from'),
          to: query.get('to'),
          bucketMillis: optionalIntOf(query.get('bucketMillis')),
        })
      })
      .get('/assembly/events', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.telemetry.events(kind, requiredId(request), visitTenantIdOf(context), query.get('after'))
      })
      .get('/assembly/operations', ({ request, context }) => {
        requirePrincipalOf(context)
        return this.telemetry.operations(kind, requiredId(request), visitTenantIdOf(context))
      }))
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
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssemblyRoutes) routes: AssemblyRoutes) {
    super()
    this.routeApp = routes.deviceRouteApp
  }
}

@Single(ApiController)
export class AssemblyProductController extends ApiController {
  readonly routeKey = PRODUCT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AssemblyRoutes) routes: AssemblyRoutes) {
    super()
    this.routeApp = routes.productRouteApp
  }
}

// -------------------------------------------------------------------- helper

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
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
  tenantId: number | null,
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
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({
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
          payload += `id: ${event.id}\ndata: ${JSON.stringify(event.data)}\n\n`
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
function receiveAnyJson(raw: string, contentType: string | null): unknown {
  const mediaType = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (mediaType !== 'application/json' || raw.trim().length === 0) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  try {
    return JSON.parse(raw)
  } catch {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
}

/**
 * 把任意值包成 `application/json` 响应。
 *
 * Kotlin 的 `markRawResponse()` + `respondRaw(value)` 是「响应体就是那个值本身」，
 * 不套统一信封。这里必须原样序列化：`0` / `false` / `""` 都是**合法**读到的值，
 * 走平台信封会被 `if (!body)` 之类的判断当成空响应。
 */
function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value ?? null), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/** Kotlin `val id: String by queryParameters`：缺省走参数校验错误。 */
function requiredId(request: Request): string {
  const id = searchParamsOf(request).get('id')
  if (id === null || id.length === 0) throw platformError('validation', '请求参数 id 不能为空')
  return id
}

/** 必填字符串参数：Kotlin `data class` 的非空字段缺省即 400。 */
function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = body[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw platformError('validation', `请求参数 ${field} 不能为空`)
  }
  return value
}

/** Kotlin `DeviceOperationInput` 的传输层解析：`value` 可为 null，其余必填。 */
function operationInputOf(body: Readonly<Record<string, unknown>>): AssemblyOperationInput {
  return {
    requestKey: requiredText(body, 'requestKey'),
    expectedRevision: requiredText(body, 'expectedRevision'),
    key: requiredText(body, 'key'),
    value: body.value,
  }
}

/** Kotlin 反序列化时数组字段必填；这里给缺省值，避免客户端漏字段导致 500。 */
function configurationOf(body: Readonly<Record<string, unknown>>): AssemblyConfiguration {
  return {
    ...body,
    components: Array.isArray(body.components) ? body.components : [],
    connections: Array.isArray(body.connections) ? body.connections : [],
    properties: Array.isArray(body.properties) ? body.properties : [],
    actions: Array.isArray(body.actions) ? body.actions : [],
    events: Array.isArray(body.events) ? body.events : [],
    enabled: body.enabled === true,
  } as unknown as AssemblyConfiguration
}

function optionalIntOf(value: string | null): number | null {
  if (value === null || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}
