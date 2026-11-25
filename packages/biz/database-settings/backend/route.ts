import {
  defineRouteApp,
  receiveObjectBody,
  requirePrincipalOf,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  DATABASE_SETTINGS_PATH,
  type ConnectionInput,
  type ConnectionView,
} from '../shared/index.ts'
import type { ConnectionSettingsService } from './connection-settings-service.ts'
import { parseConnection } from './connection-policy.ts'

/**
 * `/system/database-connection` 的旧协议路由（`GET` / `PUT` / `DELETE` 同一路径）。
 *
 * ## 为什么它在这个包的 `backend/`
 *
 * 上一版它写在宿主 `backend-ts/src/database/settings.ts` 里，是一个手写
 * `LegacyRouteModule`（`routes: ['GET','PUT','DELETE'].map(...)` + 一串
 * `if (request.method === 'PUT')`）。那是**本仓最后两处**这一类写法之一：
 * 「数据库连接设置」是一个完整功能（页面在 `frontend/`、契约在 `shared/`、
 * 领域服务在本目录），只有路由留在宿主 —— 于是宿主又多了一份与业务无关的
 * 路径知识与三段权限判断。
 *
 * 现在端点由 `defineRouteApp`（内部 `new Elysia()`）表达，端点表从
 * `app.routes` 反查；宿主只负责把服务实例传进来（以及做它独有的事：
 * 读覆盖文件、拿 `pg` / `sql.js` 做连接自检 —— 那些依赖 `node:` 模块，
 * 不能进功能包）。
 *
 * ## 三条方法同一路径
 *
 * 这不是 REST 洁癖问题：Kotlin 侧就是一个 `route(path) { get / put / delete }`，
 * 所以 `GET` 之外的任何方法在整条路径上是 **405 空体**（路径存在、方法不对），
 * 而不是 404。注册成三条独立的 `.get()/.put()/.delete()` 正好复刻这条：
 * 适配器的 `matchRoute` 按 `routes` 里的静态路径判 405。
 *
 * ## 权限是三道，不是一道
 *
 * 1. 必须有主体（401）；
 * 2. 必须是**宿主租户**的 `super_admin`（403）；
 * 3. **再查一次库**：角色被撤销、账号被禁用、或者切过租户之后，
 *    未过期的旧令牌不能继续改实例配置。
 *
 * 第 3 条最容易在迁移中丢掉 —— 它不在任何 `Guard` 里，是 Kotlin
 * Service 里的一句 `userRepository.findById(...)`。丢了以后表现为
 * 「管理员被降级后，直到令牌过期前还能改数据库地址」，一种不会自己暴露的越权。
 */
export interface DatabaseConnectionRouteDependencies {
  readonly settings: ConnectionSettingsService
  /** 宿主租户；只有它自己的超级管理员可以改实例级配置。 */
  readonly ownerTenant: number
  /**
   * 复核账号仍然有效的最小查询面。
   *
   * 用结构类型而不是 `AuthRepository`：本包不该为了一个 `findById` 而依赖
   * `system-auth`（那会把「谁能管理数据库连接」的判据绑到认证包的实现上）。
   * 宿主传 `DatabaseAuthRepository` 进来即可，少一个字段就在这里编译不过。
   */
  readonly accounts: {
    findById(userId: number): Promise<DatabaseConnectionAccount | null>
  }
}

/** 复核所需的账号字段；`null` 表示账号已不存在。 */
export interface DatabaseConnectionAccount {
  readonly tenantId: number
  readonly status: number
  readonly roles: readonly string[]
}

const SUPER_ADMIN_ROLE = 'super_admin'

export function databaseConnectionRouteApp(
  dependencies: DatabaseConnectionRouteDependencies,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(DATABASE_SETTINGS_PATH, (app) =>
    app
      // `''` 就是 `routeKey` 本身。写成完整路径会让 Elysia 再拼一次前缀，
      // 得到 `/system/database-connection/system/database-connection`；
      // 写成 `'/'` 则会多注册一条带尾斜杠的路由（实测 `app.routes` 里两条都有），
      // 而 `/system/database-connection/` 在 JVM 上是 404（末尾斜杠不折叠）。
      .get('', async ({ context }) => {
        await authorize(dependencies, context)
        return dependencies.settings.state()
      })
      .put('', async ({ context, rawBody }) => {
        await authorize(dependencies, context)
        const body = receiveObjectBody(rawBody)
        let value: ConnectionInput
        try {
          value = parseConnection(body)
        } catch {
          // 与 `parseConnection` 自己的文案不同：那条是「怎么填」的提示（给页面表单），
          // 这条是「提交的东西不是连接配置」（给直接打 API 的调用方）。Kotlin 侧
          // 也是两层 —— `SerializationException` 与 `IllegalArgumentException`。
          throw platformError('validation', '数据库连接格式无效')
        }
        await dependencies.settings.save(value)
        return dependencies.settings.state()
      })
      .delete('', async ({ context }) => {
        await authorize(dependencies, context)
        await dependencies.settings.reset()
        return dependencies.settings.state()
      }),
  )
}

/** 三道权限，见文件头部第 3 条说明。 */
async function authorize(
  dependencies: DatabaseConnectionRouteDependencies,
  context: HttpContext,
): Promise<void> {
  // `requirePrincipalOf` 返回的是**路由层**的窄主体（只声明 `userId` / `tenantId`），
  // 因为 `platform-http` 不该依赖旧协议的 `LoginPrincipal`（带 `roles` / `permissions`）。
  // 这里的 `context` 是完整的 `HttpContext`，所以从它取宽的那个 —— 不用断言，
  // 两步都是真实类型。
  requirePrincipalOf(context)
  const principal = context.principal
  if (principal === undefined || principal === null) {
    // 上面那行已经抛过 401；这条只为让类型收窄，跑不到。
    throw platformError('authentication')
  }
  const ownerTenant = dependencies.ownerTenant
  if (!principal.roles.includes(SUPER_ADMIN_ROLE)
    || principal.tenantId !== ownerTenant
    || (context.visitTenantId ?? principal.tenantId) !== ownerTenant) {
    throw platformError('authorization', '只有宿主租户超级管理员可管理数据库连接')
  }
  const account = await dependencies.accounts.findById(principal.userId)
  if (account === null
    || account.status !== 1
    || account.tenantId !== ownerTenant
    || !account.roles.includes(SUPER_ADMIN_ROLE)) {
    throw platformError('authorization', '当前账号无权管理数据库连接')
  }
}

/** 供宿主构造依赖时复用：部署配置 → 页面可见的连接描述。 */
export type { ConnectionView }
