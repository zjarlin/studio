/**
 * 推送接入的公开回调：`POST /iot/thing-ingestion/ingest`（旧 JVM
 * `InboundThingModelIngestionController`）。
 *
 * 网关/边缘设备没有平台登录态，所以整条路由标 `detail.anonymous = true`。
 * 它只负责把请求体交给 `PushIngestionService`，解码与落库都在服务里 —— 这条
 * 端点与 `/iot/ingestion` 预览面板是两件事（后者要登录态、只做配置校验）。
 */
import { ApiController, createRoutePlugin, LEGACY_BODY_SHAPE_ERROR, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { PushIngestionService } from '../runtime/push-ingestion-service.ts'

/** 与旧 JVM `Controller.routeKey` 逐字一致。 */
const PUSH_INGESTION_ROUTE_KEY = '/iot/thing-ingestion'

const TAG = '推送接入'

/**
 * 请求体解析：逐格对齐旧 Kotlin `call.receive<InboundIngestionRequest>()`。
 *
 * 旧数据类的 `sourceNodeKey` / `channel` / `payload` 都没有默认值，缺键、`null`
 * 或类型不对都会在 Jackson 反序列化阶段失败，被 Ktor 的
 * `ContentTransformationException` 兜成同一条 400 文案。`payloadEncoding` 是
 * 枚举且大小写敏感（`"hex"` 同样失败），`attributes` 是 `Map&lt;String,String&gt;`，
 * 非字符串值也是整包反序列化失败 —— 所以这里所有「形状不对」都归到
 * {@link LEGACY_BODY_SHAPE_ERROR}，不用逐字段自造文案。
 */
function requestOf(rawBody: string, request: Request): {
  readonly sourceNodeKey: string
  readonly channel: string
  readonly payload: string
  readonly payloadEncoding: string
  readonly attributes: Readonly<Record<string, string>>
} {
  const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
  return {
    sourceNodeKey: textField(body.sourceNodeKey),
    channel: textField(body.channel),
    payload: textField(body.payload),
    payloadEncoding: encodingOf(body.payloadEncoding),
    attributes: attributesOf(body.attributes),
  }
}

function bodyShapeError(): Error {
  return platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}

function textField(value: unknown): string {
  if (typeof value !== 'string') throw bodyShapeError()
  return value
}

/** 枚举默认值 `TEXT`；给了就必须逐字命中，`"hex"` 不是合法值。 */
function encodingOf(value: unknown): string {
  if (value === undefined) return 'TEXT'
  if (value === 'TEXT' || value === 'HEX' || value === 'BASE64') return value
  throw bodyShapeError()
}

function attributesOf(value: unknown): Readonly<Record<string, string>> {
  if (value === undefined) return {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw bodyShapeError()
  }
  const result: Record<string, string> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    // 旧数据类声明的是 `Map<String,String>`：一个非字符串值会让整包反序列化失败，
    // 静默丢掉那一项会让网关以为「上报成功、参数也带上了」。
    if (typeof entry !== 'string') throw bodyShapeError()
    result[key] = entry
  }
  return result
}

@Single()
export class PushIngestionRoutes {
  readonly routeApp: AnyElysia

  constructor(@inject(PushIngestionService) private readonly ingestion: PushIngestionService) {
    this.routeApp = createRoutePlugin<HttpContext>(PUSH_INGESTION_ROUTE_KEY, (app: AnyElysia) => {
      defineRuntimeRoutes(app)
        .post('/ingest', async ({ rawBody, request }) => {
          return await this.ingestion.ingest(requestOf(rawBody, request))
        }, {
          summary: '匿名推送接入回调',
          tags: [TAG],
          anonymous: true,
          // **不要**加 `rawBody: true`：那个开关在 platform-http 里是「二进制
          // 请求体」通道（`RAW_BYTES`），声明之后文本通道的 `rawBody` 反而恒为
          // `""`，`receiveJsonBody()` 每次都会报「请求体缺失」。JSON 端点用的是
          // 默认文本通道，与 `/iot/product/create` 等写侧端点同一处置。
        })
      return app
    })
  }
}

@Single(ApiController)
export class PushIngestionController extends ApiController {
  readonly routeKey = PUSH_INGESTION_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(@inject(PushIngestionRoutes) routes: PushIngestionRoutes) {
    super()
    this.routeApp = routes.routeApp
  }
}
