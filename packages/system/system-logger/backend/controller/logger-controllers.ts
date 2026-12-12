/**
 * 日志的四个 Controller。
 *
 * ## 为什么是四个薄类而不是让 `route.ts` 的工厂自带路由表
 *
 * `route.ts` 的四个工厂保持纯函数形态：用例直接传 stub 就能测端点形状，
 * 不需要容器、不需要库。Controller 只回答「我是谁、我从容器要什么」，
 * 路由行为一个字都不重复 —— 与 `system-post` / `system-sms` 同一处置。
 *
 * ## 四个类的注入面各不相同，这不是疏漏
 *
 * | Controller | 注入 | 为什么 |
 * | --- | --- | --- |
 * | `OperateLogController` | 读 + 写 + `page-list` + Excel | `/system/operate-log/page-list` 是手写查询 |
 * | `LoginLogController` | 读 + 写 + `page-list` + Excel | 同上（登录日志也有） |
 * | `ApiAccessLogController` | 读 + 写 + Excel | 契约里**没有** `page-list`（JVM 404） |
 * | `ApiErrorLogController` | 读 + 写 + 命令服务 + Excel | 唯一有 `PUT /update-status` 的模型 |
 *
 * 四个**全部**有 Excel（契约 `excel` 段的 `exportEnabled` / `importEnabled` 都是 true），
 * 所以那一位不是「某些类有」—— 它是共同项，只是都放在构造参数**最后**一位。
 *
 * ## Kotlin 对照
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single class OperateLogController(service, queries) : CrudController<OperateLog>, ExcelController<OperateLog>` | `@Single(ApiController) class OperateLogController extends ApiController` |
 * | `override val routeKey = "/system/operate-log"` | `readonly routeKey = OPERATE_LOG_ROUTE_KEY` |
 * | `override fun Route.installEndpoints()` | `readonly routeApp = createRoutePlugin(...)`（在 `route.ts`） |
 * | 构造参数由 Koin 注入 | `constructor(@inject(XxxService) …)` |
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type AnyElysia } from '@zjarlin/platform-http/backend'
import {
  API_ACCESS_LOG_ROUTE_KEY,
  API_ERROR_LOG_ROUTE_KEY,
  LOGIN_LOG_ROUTE_KEY,
  OPERATE_LOG_ROUTE_KEY,
  apiAccessLogHttpPlugin,
  apiErrorLogHttpPlugin,
  loginLogHttpPlugin,
  operateLogHttpPlugin,
} from '../route.ts'
import { LoggerExcelService } from '../logger-excel.ts'
import { ApiErrorLogCommandService } from '../service/logger-error.ts'
import { LoggerPageService } from '../service/logger-page.ts'
import { LoggerReadService } from '../service/logger-read.ts'
import { LoggerWriteService } from '../service/logger-write.ts'

/** `/system/operate-log`：满 CRUD + `GET /page-list`。 */
@Single(ApiController)
export class OperateLogController extends ApiController {
  readonly routeKey = OPERATE_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(LoggerReadService) private readonly read: LoggerReadService,
    @inject(LoggerWriteService) private readonly write: LoggerWriteService,
    @inject(LoggerPageService) private readonly pages: LoggerPageService,
    @inject(LoggerExcelService) private readonly excel: LoggerExcelService,
  ) {
    super()
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段 `this.read` 还是
    // `undefined`（`studio/AGENTS.md` 的第二条硬约束）。
    this.routeApp = operateLogHttpPlugin(this.read, this.write, this.pages, this.excel)
  }
}

/** `/system/login-log`：满 CRUD + `GET /page-list`。 */
@Single(ApiController)
export class LoginLogController extends ApiController {
  readonly routeKey = LOGIN_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(LoggerReadService) private readonly read: LoggerReadService,
    @inject(LoggerWriteService) private readonly write: LoggerWriteService,
    @inject(LoggerPageService) private readonly pages: LoggerPageService,
    @inject(LoggerExcelService) private readonly excel: LoggerExcelService,
  ) {
    super()
    this.routeApp = loginLogHttpPlugin(this.read, this.write, this.pages, this.excel)
  }
}

/** `/infra/api-access-log`：满 CRUD，没有 `page-list` / `update-status`。 */
@Single(ApiController)
export class ApiAccessLogController extends ApiController {
  readonly routeKey = API_ACCESS_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(LoggerReadService) private readonly read: LoggerReadService,
    @inject(LoggerWriteService) private readonly write: LoggerWriteService,
    @inject(LoggerExcelService) private readonly excel: LoggerExcelService,
  ) {
    super()
    this.routeApp = apiAccessLogHttpPlugin(this.read, this.write, this.excel)
  }
}

/** `/infra/api-error-log`：满 CRUD + `PUT /update-status`。 */
@Single(ApiController)
export class ApiErrorLogController extends ApiController {
  readonly routeKey = API_ERROR_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(LoggerReadService) private readonly read: LoggerReadService,
    @inject(LoggerWriteService) private readonly write: LoggerWriteService,
    @inject(ApiErrorLogCommandService) private readonly commands: ApiErrorLogCommandService,
    @inject(LoggerExcelService) private readonly excel: LoggerExcelService,
  ) {
    super()
    this.routeApp = apiErrorLogHttpPlugin(this.read, this.write, this.commands, this.excel)
  }
}
