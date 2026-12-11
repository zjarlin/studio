/**
 * 组件库（`/iot/component`）的旧协议路由：一个 `RouteApp`，八个端点，
 * 与 Kotlin `IotComponentController.routeKey` 逐字一致。
 *
 * 鉴权只校验登录（`requirePrincipalOf`），与 Kotlin `CrudController` 一致；
 * 细粒度权限在菜单层。租户取 `visitTenantIdOf(context)`（访问租户优先、回落主体租户）。
 *
 * 路径段自己从 `request.url` 取而不是用 Elysia 的 `params`（见 scada-asset 路由
 * 文件头：`bun` 下 `%2F` 不解码、非法编码直接丢段）。
 */
import { ApiController, defineRouteApp, receiveJsonBody, type AnyElysia, type RouteApp } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ComponentCatalogService } from '../service/component-catalog-service.ts'
import { ktorIntOrNull, ktorTextOrNull } from '../ktor-query.ts'
import { visibleDriverDirectoryForRequest } from '@zjarlin/iot-driver-ui/backend/runtime'
import type { ComponentSaveInput, ModelPublishInput, ProtocolConfiguration } from '../model/component-model.ts'

const ROUTE_KEY = '/iot/component'

/** Kotlin `/iot/component` 的缺省条数（`limit ?: 500`）。 */
const DEFAULT_COMPONENT_LIMIT = 500

/** Kotlin `/iot/component/models` 固定 1000，不读查询参数。 */
const COMPONENT_MODEL_LIMIT = 1000

/**
 * 组件库八个端点在接口库里的分栏。
 *
 * 与装配工作台（`物联网装配`）分开：组件库是租户级共享的一抽屉（组件 = 一种协议 +
 * 一个物模型，不挂在任何产品下），页面上是产品栏上方的**独立抽屉**，不是装配页的
 * 一部分。混成一栏会让「读装配」和「改组件库」在接口库里看起来是同一条链。
 */
const COMPONENT_TAG = '物联网组件库'

/**
 * 组件库八条端点的文档字段（`summary` + `tags`）。
 *
 * 手写而不是 `crudDetailOf`：这八个端点里只有 `save` / `remove` 是 CRUD 语义，
 * 其余是读协议清单、读物模型版本库、发布新版本 —— 套九格会得到「新建组件协议清单」
 * 这类标题。`GET /iot/component` 是**列表**（可按 `keyword` 过滤）而不是分页，
 * 也没有 `/page` 入口，所以连 `PAGE` 那一格也用不上。
 *
 * 三条 `/models` 端点用同一组名词（`物模型`）与同一个动词（`查询`/`发布`/`删除`），
 * 因为它们在页面上就是同一个「物模型库」面板的三种操作。
 *
 * `POST` 与 `PUT` 根端点都是保存组件（Kotlin `IotComponentController` 里两行同一个
 * `catalog.save()`，前端历史上有两套调用），所以共用 `SAVE` 那一格标题；两条都要在
 * 路由表里存在，否则 `PUT` 会在旧协议适配器上报 405。
 */
type ComponentOperation = 'LIST' | 'PROTOCOLS' | 'MODELS' | 'MODEL' | 'PUBLISH_MODEL' | 'SAVE' | 'UPDATE' | 'REMOVE'

const COMPONENT_DETAILS: Readonly<Record<ComponentOperation, LegacyRouteDetail>> = {
  LIST: { summary: '查询组件列表', tags: [COMPONENT_TAG] },
  PROTOCOLS: { summary: '查询组件可用协议驱动', tags: [COMPONENT_TAG] },
  MODELS: { summary: '查询物模型列表', tags: [COMPONENT_TAG] },
  MODEL: { summary: '查询物模型详情', tags: [COMPONENT_TAG] },
  PUBLISH_MODEL: { summary: '发布物模型新版本', tags: [COMPONENT_TAG] },
  SAVE: { summary: '保存组件', tags: [COMPONENT_TAG] },
  // Kotlin 两条根写端点共用同一个处理体；接口库里也要能分开点开，所以标题带方法差异。
  UPDATE: { summary: '更新组件', tags: [COMPONENT_TAG] },
  REMOVE: { summary: '删除组件', tags: [COMPONENT_TAG] },
}

@Single(ApiController)
export class ComponentController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(ComponentCatalogService) private readonly service: ComponentCatalogService,
    @inject(GRM_DB) private readonly db: Pick<Db, 'connection' | 'client'>,
  ) {
    super()
    // 根端点必须写空串而不是 `'/'`：Elysia 把 `'/'` 注册成 `/iot/component/`，
    // 而旧协议适配器在分发前用 `routes` 表对请求路径做**精确**匹配（`matchRoute`），
    // 前端发的是 `/iot/component`（无尾斜杠）→ 在路由表阶段就被判 404，
    // 根本走不到 Elysia（它自己其实两种都匹配）。空串注册成 `/iot/component`，
    // 与 Kotlin `routeKey` + `get("/")` 的实际对外路径一致。
    this.routeApp = defineRouteApp<HttpContext>(ROUTE_KEY, (app: AnyElysia) => app
      .get('', ({ request, context }) => {
        const query = searchParamsOf(request)
        // Kotlin `IotComponentController.kt`：`val keyword: String?` → `val limit: Int?`
        // → `catalog.list(keyword, limit ?: 500)`；`catalog.list()` 内部
        // `limit.coerceIn(1, 1000)`。所以 `?limit=1` 只回 1 行、`?limit=abc` 是 400，
        // 而 `?limit=0` 回 1 行（钳到下限）。
        const keyword = ktorTextOrNull(query, 'keyword')
        const limit = ktorIntOrNull(query, 'limit') ?? DEFAULT_COMPONENT_LIMIT
        return this.service.list(keyword, limit, visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.LIST })
      .get('/protocols', async () => {
        // 装配页新建组件时选协议；已启用的源码驱动必须出现在这里，
        // 否则用户即使启用了自定义协议，也选不到它。只读声明快照，不执行源码。
        return { drivers: await visibleDriverDirectoryForRequest(this.db) }
      }, { detail: COMPONENT_DETAILS.PROTOCOLS })
      .get('/models', ({ request, context }) => {
        const query = searchParamsOf(request)
        // 这条**不读 `limit`**：Kotlin 固定 `models.list(keyword, latestOnly == "true", 1000)`。
        // 实测 `:48099` `?limit=1` 回全部（上限 1000），而装配那一条 `/assembly/models`
        // 会按 `limit` 截断 —— 两条路由的默认值也与宽松度各不相同，别合并。
        const keyword = ktorTextOrNull(query, 'keyword')
        const latestOnly = ktorTextOrNull(query, 'latestOnly') === 'true'
        return this.service.models(keyword, latestOnly, COMPONENT_MODEL_LIMIT, visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.MODELS })
      .get('/models/:modelId', ({ request, context }) => {
        return this.service.model(segmentOf(request, 4), visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.MODEL })
      .post('/models', ({ context, rawBody, request }) => {
        const body = jsonOf(rawBody, request)
        return this.service.publishModel(
          { key: optionalText(body, 'key'), document: requiredText(body, 'document') } satisfies ModelPublishInput,
          visitTenantIdOf(context),
        )
      }, { detail: COMPONENT_DETAILS.PUBLISH_MODEL })
      .post('', ({ context, rawBody, request }) => {
        return this.service.save(saveInputOf(jsonOf(rawBody, request)), visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.SAVE })
      // Kotlin 的 `put { ... catalog.save(input) }`：与 POST 同义，历史前端两套调用都在用。
      .put('', ({ context, rawBody, request }) => {
        return this.service.save(saveInputOf(jsonOf(rawBody, request)), visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.UPDATE })
      .delete('/:id', ({ request, context }) => {
        return this.service.remove(segmentOf(request, 3), visitTenantIdOf(context))
      }, { detail: COMPONENT_DETAILS.REMOVE }))
  }
}

// -------------------------------------------------------------------- helper

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** 路径段下标（含 pathname 开头的空段）：`/iot/component/models/<id>` → 4，`/iot/component/<id>` → 3。 */
function segmentOf(request: Request, index: number): string {
  const raw = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function jsonOf(rawBody: string, request: Request): Readonly<Record<string, unknown>> {
  return receiveJsonBody(rawBody, request.headers.get('content-type'))
}

function requiredText(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = body[field]
  if (typeof value === 'string' && value.length > 0) return value
  throw platformError('validation', `请求参数 ${field} 不能为空`)
}

/** 可选字符串参数：缺席或空串都按「没给」处理（模型键只在编辑旧模型时才需要）。 */
function optionalText(body: Readonly<Record<string, unknown>>, field: string): string | undefined {
  const value = body[field]
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}


/**
 * `POST /iot/component` 的入参；`id` 为空/draft 视作新建，`key` 前端传了也丢弃。
 *
 * 缺席用 `null` 而不是省略键：`ComponentSaveInput.id` 是 `string | null`
 * （`exactOptionalPropertyTypes` 下 `undefined` 与 `null` 不通用），而 service 侧
 * 判的是 `id !== undefined && id !== null && id.length > 0 && !id.startsWith('draft:')`
 * —— 给 `null` 与给 `undefined` 同样落进「新建」分支。
 */
function saveInputOf(body: Readonly<Record<string, unknown>>): ComponentSaveInput {
  const rawProtocol = body.protocol
  if (rawProtocol === null || typeof rawProtocol !== 'object' || Array.isArray(rawProtocol)) {
    throw platformError('validation', '请求参数 protocol 不能为空')
  }
  const protocol = rawProtocol as Record<string, unknown>
  const properties = Array.isArray(protocol.properties) ? protocol.properties : []
  return {
    id: typeof body.id === 'string' ? body.id : null,
    title: typeof body.title === 'string' ? body.title : null,
    modelId: requiredText(body, 'modelId'),
    protocol: {
      driverId: String(protocol.driverId ?? ''),
      protocolCode: String(protocol.protocolCode ?? ''),
      properties: properties.map((item) => {
        const point = (item !== null && typeof item === 'object' && !Array.isArray(item))
          ? item as Record<string, unknown>
          : {}
        return {
          key: String(point.key ?? ''),
          ...(typeof point.readAddress === 'string' ? { readAddress: point.readAddress } : {}),
          ...(typeof point.writeAddress === 'string' ? { writeAddress: point.writeAddress } : {}),
          scale: Number.isFinite(point.scale) ? Number(point.scale) : 1,
          offset: Number.isFinite(point.offset) ? Number(point.offset) : 0,
        }
      }),
    } satisfies ProtocolConfiguration,
  }
}
