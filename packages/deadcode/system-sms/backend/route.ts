/**
 * 三个 `/system/sms-*` 模块与 `/system/sms/callback` 的路由工厂。
 *
 * 端点**实现**已经迁到 `controller/sms-controllers.ts` 的四个 `@Controller` 类
 * （Spring 注解式：`@Controller` + `@GetMapping` / `@PostMapping` / …）。这四个
 * 工厂只保留「构造实例 + 取它装好的路由」的薄壳，签名与导出名不变：
 *
 * | 工厂 | 对应 Controller |
 * | --- | --- |
 * | `smsChannelHttpPlugin(read, write, sms)` | `SmsChannelController` |
 * | `smsTemplateHttpPlugin(read, write, sms)` | `SmsTemplateController` |
 * | `smsLogHttpPlugin(read, write)` | `SmsLogController` |
 * | `smsCallbackHttpPlugin()` | `SmsCallbackController` |
 *
 * 委派的意义：既有用例（`tests/route-metadata.test.ts` 与宿主契约）直接用这四个
 * 工厂、不跑容器，构造一个 Controller 实例就等于装配了路由（`installControllers`
 * 在 `createRoutePlugin` 里把注解表翻成路由）。
 *
 * ## 端点表（`r1.py` 逐格实测，JVM `:48095` / 库 `wt_user_probe`）
 *
 * | 端点 | channel | template | log |
 * | --- | --- | --- | --- |
 * | `/page` `GET` | ✓ | ✓ | ✓ |
 * | `/get` `GET` | ✓ | ✓ | ✓ |
 * | `/simple-list` 等**六个** `GET` | **只有 `/simple-list` 与 `/list-all-simple`**，且是手写读 | ✓ | ✓ |
 * | `/list-by-condition` `GET` | **405**（路径存在、方法不对） | ✓ | ✓ |
 * | `/list-by-condition` `POST` | ✓ | ✓ | ✓ |
 * | `/create` `POST` / `/upsert` `POST` / `/update` `PUT` | ✓ | ✓ | ✓ |
 * | `/delete` / `/delete-list` `DELETE` | ✓ | ✓ | ✓ |
 * | `/send-sms` `POST` | 404 | ✓（`GET` 是 405） | 404 |
 * | `/export-excel` 一族 | 404 | 404 | 404 |
 *
 * 三处不能照抄 `system-post` 的地方：
 *
 * 1. **渠道的契约 `enabledOperations` 里没有 `SIMPLE_LIST`**，所以
 *    `SIMPLE_LIST_PATHS` 的六个别名一条都不由通用实现注册 —— `/list`、`/list-all`、
 *    `/list-simple` 在 JVM 上是 **404**（`r1.py`）；`/simple-list` 与
 *    `/list-all-simple` 存在，但那两条来自 Kotlin **手写**的 `installSmsChannelEndpoints`
 *    （都调 `SmsService.findEnabledChannels()`，不认任何参数）。
 * 2. **`GET /list-by-condition` 是 405 而不是 200**：`LIST_BY_CONDITION` 操作只注册了
 *    `POST`，而六别名里那条 `GET /list-by-condition` 属于 `SIMPLE_LIST` —— 渠道没有
 *    `SIMPLE_LIST`，于是这条 GET 不存在。Elysia 里「同路径注册了 POST、没注册 GET」
 *    自动给 405，正好对上 JVM。
 * 3. **`/system/sms/callback/**` 只有四条具体路径**，没有 wildcard：
 *    `/system/sms/callback/nope` 在 JVM 上是 **404**（`a1.py`），补一条通配会让它
 *    变成 405，等于凭空造了一个端点。
 */
import type { AnyElysia } from '@zjarlin/platform-http/backend'
import {
  SmsCallbackController,
  SmsChannelController,
  SmsLogController,
  SmsTemplateController,
} from './controller/sms-controllers.ts'
import type { SmsReadService } from './service/sms-read.ts'
import type { SmsService } from './service/sms-service.ts'
import type { SmsWriteService } from './service/sms-write.ts'

export {
  SMS_CALLBACK_ROUTE_KEY,
  SMS_CHANNEL_ROUTE_KEY,
  SMS_LOG_ROUTE_KEY,
  SMS_TEMPLATE_ROUTE_KEY,
} from './route-keys.ts'

/**
 * `/system/sms-channel` 的旧协议路由：读侧 3 + 2 条（`page`、`get`、两条手写读），
 * `POST list-by-condition`，写侧 5 条。
 */
export function smsChannelHttpPlugin(
  read: SmsReadService,
  write: SmsWriteService,
  sms: SmsService,
): AnyElysia {
  return new SmsChannelController(read, write, sms).routeApp
}

/**
 * `/system/sms-template` 的旧协议路由：六个别名全注册 + `POST /send-sms`。
 *
 * `send-sms` 的请求体走**严格** `receiveJsonBody`（`call.receive<SmsLog>()`）：
 * 空体与裸 `text/plain` 在 JVM 上都是 400 `请求体缺失、格式错误或 Content-Type 不受支持`
 * （`s1.py`），与写侧那三条宽容通道不同。
 */
export function smsTemplateHttpPlugin(
  read: SmsReadService,
  write: SmsWriteService,
  sms: SmsService,
): AnyElysia {
  return new SmsTemplateController(read, write, sms).routeApp
}

/**
 * `/system/sms-log` 的旧协议路由：六个别名全注册，没有 `send-sms`。
 *
 * 日志的 `/send-sms` 在 JVM 上是 404（`SmsLogController` 没有覆盖任何端点）——
 * 补一条会让匿名矩阵从 `404|404` 变成 `405|-`。
 */
export function smsLogHttpPlugin(
  read: SmsReadService,
  write: SmsWriteService,
): AnyElysia {
  return new SmsLogController(read, write).routeApp
}

/**
 * `/system/sms/callback`：四条**匿名** `POST`，恒回 `true`。
 *
 * 为什么只有四条具体路径：Kotlin 侧是
 * `listOf("aliyun","tencent","huawei","qiniu").forEach { post("/$it") { respond(true) } }`
 * —— 一个 `forEach`，不是通配路由。实测 `/system/sms/callback/nope` 是 **404**
 * （`a1.py`），所以这里也**不要**加 wildcard。四条都是匿名（`allowAnonymous`），
 * 因为短信服务商回调时不会带平台令牌。
 */
export function smsCallbackHttpPlugin(): AnyElysia {
  return new SmsCallbackController().routeApp
}
