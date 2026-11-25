/**
 * 协议接入面板的四条路由组：`/iot/driver`、`/iot/driver-binding`、
 * `/iot/thing-binding`、`/iot/ingestion`。
 *
 * Kotlin 侧它们分属 `DriverController`、`IotDriverBindingController` /
 * `IotThingBindingController`（通用 CrudController）与 `ThingModelIngestionController`。
 * 前端 `HttpIotIngestionService.bootstrap()` 一次性并发取 capabilities + 两类绑定
 * + 两份通用 schema，所以这里把四个前缀集中在一个装配单元里注册。
 *
 * 两类 binding 除分页读外还补 `/create` / `/update` / `/delete`：Kotlin 的通用
 * CrudController 有这三条，TS 宿主此前只注册 `/page`，导致上报接入面板保存 404、
 * 两表始终为空。
 */
import {
  defineRouteApp,
  receiveJsonBody,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { platformError, visitTenantIdOf, type CallContext } from '@zjarlin/platform-http/shared'
import { genericSchemas, listCapabilities } from '../capability-catalog.ts'
import { BindingPageService } from '../service/binding-page-service.ts'
import { BindingWriteService, type BindingWriteInput } from '../service/binding-write-service.ts'

export class IngestionController {
  readonly driverRouteApp: RouteApp<CallContext>
  readonly driverBindingRouteApp: RouteApp<CallContext>
  readonly thingBindingRouteApp: RouteApp<CallContext>
  readonly ingestionRouteApp: RouteApp<CallContext>

  constructor(
    private readonly bindings: BindingPageService,
    private readonly writes: BindingWriteService,
  ) {
    this.driverRouteApp = defineRouteApp<CallContext>('/iot/driver', (app: AnyElysia) => app
      .get('/capabilities', ({ context }) => {
        requirePrincipalOf(context)
        return listCapabilities()
      }))

    this.driverBindingRouteApp = this.defineBindingRoutes('/iot/driver-binding', 'connection')
    this.thingBindingRouteApp = this.defineBindingRoutes('/iot/thing-binding', 'thing')

    this.ingestionRouteApp = defineRouteApp<CallContext>('/iot/ingestion', (app: AnyElysia) => app
      .get('/connection-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().connectionSchema
      })
      .get('/binding-schema', ({ context }) => {
        requirePrincipalOf(context)
        return genericSchemas().bindingSchema
      }))
  }

  /**
   * 两类 binding 共用同一组动词：分页读（ownerNodeId 过滤）+ 创建/更新/逻辑删除。
   * Kotlin 的 `/create|/update|/delete` 来自通用 CrudController，这里补齐同一契约，
   * 否则「上报接入」面板保存会 404、两表永远为空。
   */
  private defineBindingRoutes(routeKey: string, kind: 'connection' | 'thing'): RouteApp<CallContext> {
    return defineRouteApp<CallContext>(routeKey, (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        const page = {
          pageNo: optionalIntOf(query.get('pageNo')),
          pageSize: optionalIntOf(query.get('pageSize')),
          ownerNodeId: query.get('ownerNodeId'),
        }
        return kind === 'connection'
          ? this.bindings.driverPage(page, visitTenantIdOf(context))
          : this.bindings.thingPage(page, visitTenantIdOf(context))
      })
      .post('/create', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.create(kind, body, visitTenantIdOf(context))
      })
      .put('/update', ({ context, rawBody, request }) => {
        requirePrincipalOf(context)
        const body = bodyOf(rawBody, request.headers.get('content-type'))
        return this.writes.update(kind, body, visitTenantIdOf(context))
      })
      .delete('/delete', ({ request, context }) => {
        requirePrincipalOf(context)
        const id = searchParamsOf(request).get('id')
        if (id === null || id.trim().length === 0) throw platformError('validation', '缺少 id')
        return this.writes.delete(kind, id, visitTenantIdOf(context))
      }))
  }
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** `receiveJsonBody` 已做 JSON 解析与错误包装，这里只收窄成写入 payload。 */
function bodyOf(rawBody: string, contentType: string | null): BindingWriteInput {
  return receiveJsonBody(rawBody, contentType) as unknown as BindingWriteInput
}

function optionalIntOf(value: string | null): number | null {
  if (value === null || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}
