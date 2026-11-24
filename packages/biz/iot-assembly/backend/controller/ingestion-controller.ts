/**
 * 协议接入面板的四条路由组：`/iot/driver`、`/iot/driver-binding`、
 * `/iot/thing-binding`、`/iot/ingestion`。
 *
 * Kotlin 侧它们分属 `DriverController`、`IotDriverBindingController` /
 * `IotThingBindingController`（通用 CrudController）与 `ThingModelIngestionController`。
 * 前端 `HttpIotIngestionService.bootstrap()` 一次性并发取 capabilities + 两类绑定
 * + 两份通用 schema，所以这里把四个前缀集中在一个装配单元里注册。
 */
import {
  defineRouteApp,
  requirePrincipalOf,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { visitTenantIdOf, type CallContext } from '@zjarlin/platform-http/shared'
import { genericSchemas, listCapabilities } from '../capability-catalog.ts'
import { BindingPageService } from '../service/binding-page-service.ts'

export class IngestionController {
  readonly driverRouteApp: RouteApp<CallContext>
  readonly driverBindingRouteApp: RouteApp<CallContext>
  readonly thingBindingRouteApp: RouteApp<CallContext>
  readonly ingestionRouteApp: RouteApp<CallContext>

  constructor(private readonly bindings: BindingPageService) {
    this.driverRouteApp = defineRouteApp<CallContext>('/iot/driver', (app: AnyElysia) => app
      .get('/capabilities', ({ context }) => {
        requirePrincipalOf(context)
        return listCapabilities()
      }))

    this.driverBindingRouteApp = defineRouteApp<CallContext>('/iot/driver-binding', (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.bindings.driverPage(
          {
            pageNo: optionalIntOf(query.get('pageNo')),
            pageSize: optionalIntOf(query.get('pageSize')),
            ownerNodeId: query.get('ownerNodeId'),
          },
          visitTenantIdOf(context),
        )
      }))

    this.thingBindingRouteApp = defineRouteApp<CallContext>('/iot/thing-binding', (app: AnyElysia) => app
      .get('/page', ({ request, context }) => {
        requirePrincipalOf(context)
        const query = searchParamsOf(request)
        return this.bindings.thingPage(
          {
            pageNo: optionalIntOf(query.get('pageNo')),
            pageSize: optionalIntOf(query.get('pageSize')),
            ownerNodeId: query.get('ownerNodeId'),
          },
          visitTenantIdOf(context),
        )
      }))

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
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

function optionalIntOf(value: string | null): number | null {
  if (value === null || value.trim().length === 0) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}
