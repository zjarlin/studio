/**
 * `/iot/driver/runtime`：运行期源码驱动的草稿、校验与启停。
 *
 * ## 为什么端点前缀与 `/iot/driver` 共用同一段
 *
 * 页面的主题是“驱动”，运行期驱动只是驱动阵列里的另一类卡片。把写接口放到
 * `/iot/driver` 下而把列表另外开一张表，会出现「目录查内置、阵列查运行期」两份
 * 来源；这里统一成 `/iot/driver/runtime`，列表本身仍由 service 合并内置与运行期。
 *
 * ## 读与写的权限不同
 *
 * `list` / `get` / `template` 只要求登录（与驱动目录相同的读权限）；校验、创建、
 * 更新、启停与删除都会执行或改变作者源码，统一要求 `iot:driver:manage`。
 * 启用动作的风险最高：源码在采集 worker 主进程里执行，页面另有二次确认；
 * 服务端仍要独立判权限，不能只依赖按钮可见性。
 *
 * ## 错误 → HTTP 语义
 *
 * `RuntimeDriverServiceError.code` 是领域分类，控制器把它映射成平台错误。
 * 校验失败不是 HTTP 错误（200 + `valid:false`），因为编辑器边输入边校验，
 * 请求拦截器不该为每一段未完成的源码弹一次错误。
 */
import { ApiController, createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, requirePrincipal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { RouteDetailLike } from '@zjarlin/platform-http/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import {
  RuntimeDriverService,
  RuntimeDriverServiceError,
  type RuntimeDriverServiceErrorCode,
} from '../runtime/service.ts'
import type { RuntimeDriverWriteBody } from '../../shared/runtime-driver.ts'

const ROUTE_KEY = '/iot/driver/runtime'

const DRIVER_TAG = '驱动运行时'

type RuntimeOperation =
  | 'LIST'
  | 'GET'
  | 'TEMPLATE'
  | 'VALIDATE'
  | 'CREATE'
  | 'UPDATE'
  | 'ENABLE'
  | 'DISABLE'
  | 'REMOVE'

const OPERATION_DETAILS: Readonly<Record<RuntimeOperation, RouteDetailLike>> = {
  LIST: { summary: '查询内置与运行期驱动阵列', tags: [DRIVER_TAG] },
  GET: { summary: '读取运行期驱动源码', tags: [DRIVER_TAG] },
  TEMPLATE: { summary: '获取运行期驱动源码模板', tags: [DRIVER_TAG] },
  VALIDATE: { summary: '校验运行期驱动源码', tags: [DRIVER_TAG] },
  CREATE: { summary: '新建运行期驱动草稿', tags: [DRIVER_TAG] },
  UPDATE: { summary: '更新运行期驱动源码', tags: [DRIVER_TAG] },
  ENABLE: { summary: '启用运行期驱动', tags: [DRIVER_TAG] },
  DISABLE: { summary: '停用运行期驱动', tags: [DRIVER_TAG] },
  REMOVE: { summary: '删除运行期驱动草稿', tags: [DRIVER_TAG] },
}

@Single(ApiController)
export class RuntimeDriverController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia
  private readonly service: RuntimeDriverService

  constructor(@inject(GRM_DB) db: Pick<Db, 'connection' | 'client' | 'registerModels'>) {
    super()
    this.service = new RuntimeDriverService(db)
    this.routeApp = createRoutePlugin<HttpContext>(ROUTE_KEY, (app: AnyElysia) => { defineRuntimeRoutes(app)
  .get('/list', ({ context }) => {
          this.authorizeRead(context)
          return this.service.list()
        }, OPERATION_DETAILS.LIST)
        .get('/get', ({ context, request }) => {
          this.authorizeRead(context)
          return this.run(() => this.service.get(idOf(request)))
        }, OPERATION_DETAILS.GET)
        .get('/template', ({ context }) => {
          this.authorizeRead(context)
          return this.service.template()
        }, OPERATION_DETAILS.TEMPLATE)
        .post('/validate', ({ context, request, rawBody }) => {
          this.authorizeWrite(context)
          return this.run(() => this.service.validate(bodyOf(request, rawBody)))
        }, OPERATION_DETAILS.VALIDATE)
        .post('', ({ context, request, rawBody }) => {
          this.authorizeWrite(context)
          return this.run(() => this.service.create(bodyOf(request, rawBody)))
        }, OPERATION_DETAILS.CREATE)
        .put('', ({ context, request, rawBody }) => {
          this.authorizeWrite(context)
          return this.run(() => this.service.update(idOf(request), bodyOf(request, rawBody)))
        }, OPERATION_DETAILS.UPDATE)
        .post('/enable', ({ context, request }) => {
          this.authorizeWrite(context)
          return this.run(() => this.service.enable(idOf(request)))
        }, OPERATION_DETAILS.ENABLE)
        .post('/disable', ({ context, request }) => {
          this.authorizeWrite(context)
          return this.run(() => this.service.disable(idOf(request)))
        }, OPERATION_DETAILS.DISABLE)
        .delete('', ({ context, request }) => {
          this.authorizeWrite(context)
          return this.run(async () => {
            await this.service.remove(idOf(request))
            return { ok: true }
          })
        }, OPERATION_DETAILS.REMOVE)
    return app })
  }

  /** 读目录只要求登录；与驱动目录端点同一口径。 */
  private authorizeRead(context: HttpContext): void {
    requirePrincipal(context)
  }

  /** 写接口执行作者源码或改变装载集合；需要独立的驱动管理权限。 */
  private authorizeWrite(context: HttpContext): void {
    const principal = requirePrincipal(context)
    const allowed = principal.roles.includes('super_admin')
      || principal.roles.includes('*:*:*')
      || principal.permissions.includes('*:*:*')
      || principal.permissions.includes('iot:driver:manage')
    if (!allowed) throw platformError('authorization', '没有运行期驱动管理权限')
  }

  /**
   * 领域错误 → 平台错误。
   *
   * 源码不合法走 400（调用方要改源码），协议冲突 / 版本冲突 / 启用中的删除走 409，
   * 内置行不可写走 400。校验端点的 `valid:false` 不经过这里，它仍返回 200。
   */
  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action()
    } catch (error) {
      if (error instanceof RuntimeDriverServiceError) {
        throw platformError(statusOf(error.code), error.message)
      }
      throw error
    }
  }
}

/**
 * 领域错误 → 平台错误类别。
 *
 * `BUILTIN` 是「调用方选错对象」而不是冲突：内置行本来就没有写接口，
 * 400 比 409 更能让页面把提示落在「这条不能改」上。
 */
function statusOf(code: RuntimeDriverServiceErrorCode): 'validation' | 'notFound' | 'conflict' {
  switch (code) {
    case 'NOT_FOUND':
      return 'notFound'
    case 'PROTOCOL_CONFLICT':
    case 'VERSION_CONFLICT':
    case 'ENABLED':
      return 'conflict'
    default:
      return 'validation'
  }
}

function idOf(request: Request): string {
  const id = new URL(request.url).searchParams.get('id')?.trim() ?? ''
  if (id === '') throw platformError('validation', '请求参数 id 不能为空')
  return id
}

/** 写接口只接受对象体；`source` 的字符串校验留给 service 统一报错。 */
function bodyOf(request: Request, rawBody: string): RuntimeDriverWriteBody {
  const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
  return {
    ...(typeof body['name'] === 'string' ? { name: body['name'] } : {}),
    source: typeof body['source'] === 'string' ? body['source'] : '',
  }
}
