import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, createRoutePlugin, receiveObjectBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ConnectionSettingsService } from './connection-settings-service.ts'
import type { DatabaseConnectionApi } from './connection-model.ts'
import { DATABASE_CONNECTION_PATH, type ConnectionInput } from '../../shared/index.ts'
import { parseConnection } from './connection-policy.ts'

/**
 * `/system/database-connection`：当前连接、下次启动生效的连接、重启提示。
 *
 * ## 形态与其余 Controller 一致
 *
 * 与 `system-area` / `system-post` / `system-foundation` 逐行对应：`@Single(ApiController)`、
 * `readonly routeKey`、构造函数里 `@inject(XxxService)` 拿服务。区别只有一条：
 * `routeApp` 是**getter**，不是构造函数末尾赋的字段。
 *
 * ## 为什么 `routeApp` 必须是 getter
 *
 * 它的 Service 内部挂着一条**可选**的宿主端口（`DATABASE_DEPLOYMENT`），而
 * `cordis-ext` 的 `InversifyBackend` 在每次 `bindInstance` 之后都会 eager 实例化
 * 已满足依赖的 `@Single` provider。宿主先绑 `GRM_DB`、后绑部署端口，于是本
 * Controller 会在「部署端口还没绑」那一刻被造出来 —— 构造期赋值的 `routeApp`
 * 就会永久固化成 `undefined`，症状是端点静默 404（构建全绿、日志干净）。
 * getter 把这次读取推迟到**装配层真正问「有哪些路由」的那一刻**
 * （`routeAppsOf`），顺序就不再重要。
 *
 * ## 为什么 routeApp 是 `| undefined`
 *
 * 契约夹具与浏览器形态不提供覆盖文件（要 `node:fs`），于是 `service.available` 为
 * `false`。这时必须**不贡献路由**，由 `routeAppsOf` 跳过：
 *
 * - 用 `@inject(DATABASE_DEPLOYMENT)` 会让缺绑定时 `BINDING_NOT_FOUND` 把
 *   `root.di.getAll(ApiController)` **整体抛出** —— 其余 Controller 一条路由都挂不上，
 *   症状是「整站 404」，根因却是「这台机器没有数据库连接设置功能」；
 * - 用空 `createRoutePlugin` 冒充「没挂」会注册出一个真实前缀，把
 *   `/system/database-connection/**` 从 404 变成 405，匿名探测据此就能判断
 *   「这台机器有没有这个端点」。
 *
 * 可选性只落在**宿主端口**这一层，本包内部依赖（`GRM_DB`）不许写成可选 ——
 * 那是装配错误，应当响亮失败。
 */
@Single(ApiController)
export class DatabaseConnectionController extends ApiController {
  readonly routeKey = '/system/database-connection'

  /** 首次问到时才建一次；端口未绑时恒为 `undefined`（`routeAppsOf` 跳过）。 */
  private mounted: AnyElysia | undefined

  constructor(@inject(ConnectionSettingsService) private readonly settings: DatabaseConnectionApi) {
    super()
  }

  get routeApp(): AnyElysia | undefined {
    if (!this.settings.available) return undefined
    this.mounted ??= this.defineRoutes()
    return this.mounted
  }

  private defineRoutes(): AnyElysia {
    return createRoutePlugin<HttpContext>(DATABASE_CONNECTION_PATH, (app) => { defineRuntimeRoutes(app)
  .get('', async () => {
          await this.settings.authorize()
          return this.settings.state()
        }, { summary: '读取数据库连接设置', tags: ['系统'] })
        .put('', async ({ rawBody }) => {
          await this.settings.authorize()
          let value: ConnectionInput
          try {
            value = parseConnection(receiveObjectBody(rawBody))
          } catch {
            throw platformError('validation', '数据库连接格式无效')
          }
          await this.settings.save(value)
          return this.settings.state()
        }, { summary: '保存数据库连接设置', tags: ['系统'] })
        .delete('', async () => {
          await this.settings.authorize()
          await this.settings.reset()
          return this.settings.state()
        }, { summary: '重置数据库连接设置', tags: ['系统'] })
    return app })
  }
}
