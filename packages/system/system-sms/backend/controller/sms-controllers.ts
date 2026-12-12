/**
 * 短信的四个 Controller：渠道、模板、日志、服务商回调。
 *
 * ## 为什么是四个薄类而不是让 `route.ts` 的工厂自带路由表
 *
 * `route.ts` 的四个工厂（`smsChannelHttpPlugin` / `smsTemplateHttpPlugin` /
 * `smsLogHttpPlugin` / `smsCallbackHttpPlugin`）保持纯函数形态：用例直接传 stub 就能
 * 测端点形状，不需要容器、不需要库。Controller 只回答「我是谁、我从容器要什么」，
 * 路由行为一个字都不重复 —— 与 `system-post` / `system-foundation` 同一处置。
 *
 * ## 四个类的注入面各不相同，这不是疏漏
 *
 * | Controller | 注入 | 为什么 |
 * | --- | --- | --- |
 * | `SmsChannelController` | 读 + 写 + `SmsService` | 两条手写读走 `SmsService.findEnabledChannels()` |
 * | `SmsTemplateController` | 读 + 写 + `SmsService` | `POST /send-sms` 走 `SmsService.send()` |
 * | `SmsLogController` | 读 + 写 | 没有 `send-sms`（JVM 上 404），也没有手写读 |
 * | `SmsCallbackController` | 无 | 四条匿名回调恒回 `true`，不读库 |
 *
 * `SmsCallbackController` 的构造参数为空是**故意的**：给它塞一个未使用的服务会让
 * 「回调要不要连库」这个问题在每次读代码时重新审一遍。Kotlin 那个类也是零构造参数。
 *
 * ## Kotlin 对照
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single class SmsChannelController(service, smsService) : CrudController<SmsChannel>` | `@Single(ApiController) class SmsChannelController extends ApiController` |
 * | `override val routeKey = "/system/sms-channel"` | `readonly routeKey = SMS_CHANNEL_ROUTE_KEY` |
 * | `override fun Route.installEndpoints()` | `readonly routeApp = createRoutePlugin(...)`（在 `route.ts`） |
 * | 构造参数由 Koin 注入 | `constructor(@inject(XxxService) …)` |
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type AnyElysia } from '@zjarlin/platform-http/backend'
import {
  SMS_CALLBACK_ROUTE_KEY,
  SMS_CHANNEL_ROUTE_KEY,
  SMS_LOG_ROUTE_KEY,
  SMS_TEMPLATE_ROUTE_KEY,
  smsCallbackHttpPlugin,
  smsChannelHttpPlugin,
  smsLogHttpPlugin,
  smsTemplateHttpPlugin,
} from '../route.ts'
import { SmsReadService } from '../service/sms-read.ts'
import { SmsService } from '../service/sms-service.ts'
import { SmsWriteService } from '../service/sms-write.ts'

/**
 * `/system/sms-channel`：八条常规 CRUD 端点 + 两条**手写**读。
 *
 * 与模板/日志的差别就是那两条手写读（`/simple-list`、`/list-all-simple`）与
 * 缺掉的 `SIMPLE_LIST` 其余四个别名 —— 见 `route.ts` 文件头。
 */
@Single(ApiController)
export class SmsChannelController extends ApiController {
  readonly routeKey = SMS_CHANNEL_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(SmsReadService) private readonly read: SmsReadService,
    @inject(SmsWriteService) private readonly write: SmsWriteService,
    @inject(SmsService) private readonly sms: SmsService,
  ) {
    super()
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段
    // `this.read` 还是 `undefined`（`studio/AGENTS.md` 的第二条硬约束）。
    this.routeApp = smsChannelHttpPlugin(this.read, this.write, this.sms)
  }
}

/** `/system/sms-template`：六个别名全注册，外加 `POST /send-sms`。 */
@Single(ApiController)
export class SmsTemplateController extends ApiController {
  readonly routeKey = SMS_TEMPLATE_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(SmsReadService) private readonly read: SmsReadService,
    @inject(SmsWriteService) private readonly write: SmsWriteService,
    @inject(SmsService) private readonly sms: SmsService,
  ) {
    super()
    this.routeApp = smsTemplateHttpPlugin(this.read, this.write, this.sms)
  }
}

/**
 * `/system/sms-log`：六个别名 + 五条写，**没有** `send-sms`。
 *
 * 日志的 `/send-sms` 在 JVM 上是 404（`SmsLogController` 没有覆盖任何端点）——
 * 补一条会让匿名矩阵从 `404|404` 变成 `405|-`。
 */
@Single(ApiController)
export class SmsLogController extends ApiController {
  readonly routeKey = SMS_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(SmsReadService) private readonly read: SmsReadService,
    @inject(SmsWriteService) private readonly write: SmsWriteService,
  ) {
    super()
    this.routeApp = smsLogHttpPlugin(this.read, this.write)
  }
}

/**
 * `/system/sms/callback`：四条**匿名** `POST`，恒回 `true`。
 *
 * 零构造参数：短信服务商回调时不带平台令牌、也不读库（见文件头表格）。
 */
@Single(ApiController)
export class SmsCallbackController extends ApiController {
  readonly routeKey = SMS_CALLBACK_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor() {
    super()
    this.routeApp = smsCallbackHttpPlugin()
  }
}
