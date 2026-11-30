import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  ApiController,
  defineRouteApp,
  receiveObjectBody,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { PluginRegistryService } from '../service/plugin-registry-service.ts'
import { pluginRegistryChangeOf, pluginRegistryIdOf } from '../model/plugin-registry-model.ts'

const ROUTE_KEY = '/system/runtime-plugin'

/**
 * 这四条在接口库里归到哪一栏。
 *
 * 一个中文栏目名，四条共用：`GET` / `PUT` / `DELETE` / `POST remove` 是同一张全局表
 * 上的四种动作，拆栏会让「读注册表」和「改注册表」飘到两个抽屉里。
 */
const RUNTIME_PLUGIN_DOC_TAG = '插件注册表'

/** 一条端点的文档字段，直接喂给 `defineRouteApp` 的 `{ detail }`。 */
interface PluginRegistryRouteDetail {
  readonly summary: string
  readonly tags: string[]
}

/** 一句话说明 + 栏目；标题只描述动作，不带任何 id（`id` 是调用方给的）。 */
function docOf(summary: string): PluginRegistryRouteDetail {
  return { summary, tags: [RUNTIME_PLUGIN_DOC_TAG] }
}

/** 运行期插件注册表端点；全局表只允许平台管理员修改。 */
@Single(ApiController)
export class PluginRegistryController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(PluginRegistryService) private readonly service: PluginRegistryService) {
    super()
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(ROUTE_KEY, (app) => app
      .get('', async ({ context }) => {
        this.authorize(context)
        const rows = await this.service.list()
        return rows
      }, {
        detail: docOf('查询运行期插件注册表'),
      })
      .put('', async ({ context, rawBody }) => {
        this.authorize(context)
        const body = receiveObjectBody(rawBody)
        const change = pluginRegistryChangeOf(body)
        await this.service.apply(change)
        return { ok: true }
      }, {
        detail: docOf('写入运行期插件注册表（安装 / 启用 / 排序）'),
      })
      .delete('', async ({ context, request }) => {
        this.authorize(context)
        const id = new URL(request.url).searchParams.get('id') ?? ''
        const pluginId = pluginRegistryIdOf({ id })
        await this.service.remove(pluginId)
        return { ok: true }
      }, {
        detail: docOf('删除运行期插件条目（编号走查询串）'),
      })
      .post('/remove', async ({ context, rawBody }) => {
        this.authorize(context)
        const body = receiveObjectBody(rawBody)
        const pluginId = pluginRegistryIdOf(body)
        await this.service.remove(pluginId)
        return { ok: true }
      }, {
        // 与上面那条 `DELETE` **不是**重复端点：这条收 JSON 请求体，那条读查询串。
        // 两种都留着是兼容已有调用方（旧客户端用 `POST` + body，新代码用 `DELETE`）。
        detail: docOf('删除运行期插件条目（编号走请求体）'),
      }))
  }

  private authorize(context: HttpContext): void {
    const principal = context.principal
    if (principal === undefined || principal === null) {
      throw platformError('authentication')
    }
    const allowed = principal.roles.includes('super_admin')
      || principal.permissions.includes('*:*:*')
      || principal.permissions.includes('system:plugin:manage')
    if (!allowed) {
      throw platformError('authorization', '没有插件市场管理权限')
    }
  }
}
