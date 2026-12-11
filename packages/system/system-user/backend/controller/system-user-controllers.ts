import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp, type RouteHttpContext } from '@zjarlin/platform-http/backend'
import { DeptReadService } from '../dept-read.ts'
import { DeptTreeWriteService } from '../dept-tree-write.ts'
import { DeptWriteService } from '../dept-write.ts'
import { MenuReadService } from '../menu-read.ts'
import { MenuTreeWriteService } from '../menu-tree-write.ts'
import { MenuWriteService } from '../menu-write.ts'
import { PermissionService } from '../permission.ts'
import { permissionRouteApp } from '../permission-route.ts'
import { UserPreferenceService } from '../preference-service.ts'
import { RoleExcelService } from '../role-excel.ts'
import { RoleReadService } from '../role-read.ts'
import { RoleWriteService } from '../role-write.ts'
import { UserReadService } from '../service/user-read.ts'
import { UserWriteService } from '../service/user-write.ts'
import { deptRouteApp, menuRouteApp, roleRouteApp, userPreferenceRouteApp } from '../route.ts'
import { UserController } from './user-controller.ts'

export { UserController }
import type { MenuCatalogApi } from '../contract.ts'
import { MenuCatalogService } from '../service.ts'

/**
 * 部门、角色、菜单、用户与用户偏好的五个 Controller。
 *
 * ## 五个而不是一个
 *
 * `routeKey` 各不相同（`/system/dept`、`/system/role`、`/system/menu`、
 * `/system/user`、`/system/user/preferences`），而适配器按**最长前缀**分流。
 * 合成一个 app 就等于把几个基址里最长那个当成共同前缀 —— `/system/dept/**` 与
 * `/system/menu/**` 会争同一个入口，任一侧返回 `NOT_HANDLED` 时就落到另一侧。
 *
 * `/system/user` 与 `/system/user/preferences` 这一对是**同前缀的两层**：适配器
 * 先按最长前缀匹配，`/system/user/preferences/**` 归偏好，剩下的 `/system/user/**`
 * 归用户；两者都不存在的路径才是 404。
 *
 * ## 写服务用 `@inject` 且**必须**注入，不写成可选
 *
 * `route.ts` 里三个工厂的写参数是 `crud?: DeptWriteService` 这类可选形参，
 * 那是给**单元用例**用的（只测读侧端点形状时不必造真库）。这里五个服务全在
 * 容器里（`@Single()` + `@inject(GRM_DB)`），没有「缺一个」的正当情形，
 * 所以不传 `undefined`：把可选留在这里，等于让「接线漏了」表现成
 * 「某几条端点在线上不存在」，而不是装配期报错。
 *
 * `MenuCatalogService` 依赖 `MENU_CATALOG_LOCK`，那把锁由
 * `DatabaseMenuCatalogLock` 以 `@Single(MENU_CATALOG_LOCK)` + `@inject(GRM_DB)`
 * 自己登记 —— 于是「PostgreSQL 跨进程 advisory lock / sql.js 进程内锁」跟着方言走，
 * 宿主不必再记得按部署形态换实现，也不再 `new` 它。
 * 注入的是契约 `MenuCatalogApi` 而不是实现类：本 Controller 只调用
 * `synchronize` / 元数据读取那几个方法，认实现类会让它认识锁。
 */
@Single(ApiController)
export class DeptController extends ApiController {
  readonly routeKey = '/system/dept'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(
    @inject(DeptReadService) private readonly read: DeptReadService,
    @inject(DeptTreeWriteService) private readonly treeWrite: DeptTreeWriteService,
    @inject(DeptWriteService) private readonly write: DeptWriteService,
  ) {
    super()
    this.routeApp = deptRouteApp(this.read, this.treeWrite, this.write)
  }
}

@Single(ApiController)
export class RoleController extends ApiController {
  readonly routeKey = '/system/role'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(
    @inject(RoleReadService) private readonly read: RoleReadService,
    @inject(RoleWriteService) private readonly write: RoleWriteService,
    @inject(RoleExcelService) private readonly excel: RoleExcelService,
  ) {
    super()
    this.routeApp = roleRouteApp(this.read, this.write, this.excel)
  }
}

@Single(ApiController)
export class MenuController extends ApiController {
  readonly routeKey = '/system/menu'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(
    @inject(MenuReadService) private readonly read: MenuReadService,
    @inject(MenuCatalogService) private readonly catalog: MenuCatalogApi,
    @inject(MenuWriteService) private readonly write: MenuWriteService,
    @inject(MenuTreeWriteService) private readonly treeWrite: MenuTreeWriteService,
  ) {
    super()
    this.routeApp = menuRouteApp(this.read, this.catalog, this.write, this.treeWrite)
  }
}

/**
 * `/system/permission` 五条：角色-菜单、角色数据范围、用户-角色。
 *
 * 单独一个 Controller 而不是并进 `RoleController` / `UserController`：
 * `routeKey` 是 `/system/permission`，与 `/system/role`、`/system/user` 平级。
 * 并进去就等于给那两个 Controller 各加一个「第二个基址」，而适配器只按最长前缀
 * 分流 —— `/system/permission/**` 会被 `/system/role` 的入口先吃掉一条，
 * 结果是「哪一侧先返回 `NOT_HANDLED` 就落到另一侧」，取决于 `getAll()` 顺序。
 *
 * 依赖只有 `PermissionService` 一个：五条端点的读写都收敛在它里面。
 */
@Single(ApiController)
export class PermissionController extends ApiController {
  readonly routeKey = '/system/permission'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(@inject(PermissionService) private readonly permission: PermissionService) {
    super()
    this.routeApp = permissionRouteApp(this.permission)
  }
}

/**
 * 设置中心的偏好读写。
 *
 * `routeKey` 是 `/system/user/preferences` 而不是 `/system/user`：后者会让适配器
 * 把它当成 `/system/user/**` 的通配入口，于是 `/system/user/profile`（认证包）
 * 与它争同一条前缀 —— 谁先返回 `NOT_HANDLED` 就落到另一个，而那取决于
 * `getAll()` 顺序。
 */
@Single(ApiController)
export class UserPreferenceController extends ApiController {
  readonly routeKey = '/system/user/preferences'
  readonly routeApp: RouteApp<RouteHttpContext>

  constructor(@inject(UserPreferenceService) private readonly preferences: UserPreferenceService) {
    super()
    this.routeApp = userPreferenceRouteApp(this.preferences)
  }
}
