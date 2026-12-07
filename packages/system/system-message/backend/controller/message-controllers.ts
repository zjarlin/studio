/**
 * `system/message` 的四个 Controller。
 *
 * ## 为什么是四个薄类而不是让 `route.ts` 的工厂自带组件身份
 *
 * `route.ts` 的四个工厂保持纯函数形态：用例直接传 stub 就能测端点形状，
 * 不需要容器、不需要库。Controller 只回答「我是谁、我从容器要什么」，
 * 路由行为一个字都不重复 —— 与 `system-post` / `system-sms` / `system-logger`
 * 同一处置。
 *
 * ## 四个类与 Kotlin 的对应
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single class UserMessageController(service, applicationService) : CrudController<UserMessage>` | `UserMessageController`（同一 `routeKey`） |
 * | 契约 `aliasPaths = ["/system/notify-message"]` 上再装一遍同一套端点 | `NotifyMessageAliasController`（同 Service，另一个 `routeKey`） |
 * | `@Single class NoticeController(service, publishingService) : CrudController<Notice>` | `NoticeController` |
 * | `@Single class NotifyTemplateController(service, applicationService) : CrudController<NotifyTemplate>` | `NotifyTemplateController` |
 * | 构造参数由 Koin 注入 | `constructor(@inject(XxxService) …)` |
 *
 * ## 为什么别名要单开一个类，而不是在一段代码里注册两个 `routeKey`
 *
 * `ApiController.routeKey` 是**单个字符串**，适配器按它做最长前缀匹配；
 * `routeAppsOf` 还会拒绝同一个 `routeKey` 被两个 Controller 认领。要让
 * `/system/notify-message` 也通，只能有第二个 Controller 实例、携带另一个
 * `routeKey`，而它注入的 Service 与前者完全相同（同一张表、同一套语义）。
 *
 * ## 注入面：`UserMessage` / `NotifyTemplate` 两个 Controller 用不到 `MessageReadService.findNotice*`
 *
 * 但**读侧仍是同一个类**（Kotlin 侧也是 `MessageReadService` + `MessageWriteService`
 * 两个 `@Single`）。按基址拆成四个读服务会让「同一张表的读投影」有四份，而
 * 那正是本轮要避免的漂移。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  NOTICE_ROUTE_KEY,
  NOTIFY_MESSAGE_ROUTE_KEY,
  NOTIFY_TEMPLATE_ROUTE_KEY,
  USER_MESSAGE_ROUTE_KEY,
  noticeRouteApp,
  notifyTemplateRouteApp,
  userMessageRouteApp,
} from '../route.ts'
import { MessageReadService } from '../service/message-read.ts'
import { MessageWriteService } from '../service/message-write.ts'

/** `/system/user-message`：十四个通用 CRUD + 九条手写读 + 四条已读命令。 */
@Single(ApiController)
export class UserMessageController extends ApiController {
  readonly routeKey = USER_MESSAGE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(MessageReadService) private readonly read: MessageReadService,
    @inject(MessageWriteService) private readonly write: MessageWriteService,
  ) {
    super()
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段 `this.read` 还是
    // `undefined`（`studio/AGENTS.md` 的第二条硬约束）。
    this.routeApp = userMessageRouteApp(this.read, this.write, USER_MESSAGE_ROUTE_KEY)
  }
}

/**
 * `/system/notify-message`：`UserMessage` 契约的 `aliasPaths[0]`，端点表与
 * `/system/user-message` **逐条相同**（同一个工厂、同一批 Service）。
 */
@Single(ApiController)
export class NotifyMessageAliasController extends ApiController {
  readonly routeKey = NOTIFY_MESSAGE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(MessageReadService) private readonly read: MessageReadService,
    @inject(MessageWriteService) private readonly write: MessageWriteService,
  ) {
    super()
    this.routeApp = userMessageRouteApp(this.read, this.write, NOTIFY_MESSAGE_ROUTE_KEY)
  }
}

/** `/system/notice`：十四个通用 CRUD + `POST /publish`。 */
@Single(ApiController)
export class NoticeController extends ApiController {
  readonly routeKey = NOTICE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(MessageReadService) private readonly read: MessageReadService,
    @inject(MessageWriteService) private readonly write: MessageWriteService,
  ) {
    super()
    this.routeApp = noticeRouteApp(this.read, this.write)
  }
}

/** `/system/notify-template`：十四个通用 CRUD + `POST /send-notify`。 */
@Single(ApiController)
export class NotifyTemplateController extends ApiController {
  readonly routeKey = NOTIFY_TEMPLATE_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(MessageReadService) private readonly read: MessageReadService,
    @inject(MessageWriteService) private readonly write: MessageWriteService,
  ) {
    super()
    this.routeApp = notifyTemplateRouteApp(this.read, this.write)
  }
}
