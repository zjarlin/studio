/**
 * 三组旧协议路由：`/system/sms-channel`、`/system/sms-template`、`/system/sms-log`，
 * 外加 `/system/sms/callback`（四条匿名回调）。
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
 *
 * ## 请求体三条通道（`v1.py` / `s1.py` 逐条实测）
 *
 * | 端点族 | 通道 | 空体 | `text/plain` + 合法 JSON |
 * | --- | --- | --- | --- |
 * | 五条写（`create` / `upsert` / `update`） | `receiveCrudWriteBody` | 400 | **200** |
 * | `POST list-by-condition` | `receiveTextBody` | **200**（全量） | 200 |
 * | `POST send-sms` | `receiveJsonBody`（严格） | 400 | **400** |
 *
 * 三条不能合并：JVM 侧它们是三个不同的入口（`receiveCrudEntity` /
 * `receiveOptionalCrudEntity` / `call.receive<SmsLog>()`），行为确实不同。
 *
 * ## 接口文档字段（`summary` / `tags`）
 *
 * 43 条 operation 每条都声明了 `{ detail: { summary, tags } }`：接口库把 operation
 * 变成卡片时，`summary` 是标题、`tags` 是分栏。不声明时标题回落成 `operationId`
 * （`post_system_sms_callback_aliyun`），分栏回落成路径前两段 —— 于是
 * `sms-channel` / `sms-template` / `sms-log` / `sms` 被切成四栏，最后一栏里只有
 * 一个 `callback`。
 *
 * 两条约定：
 *
 * | 约定 | 为什么 |
 * | --- | --- |
 * | 分栏**只有** {@link SMS_DOC_TAG} 一个词 | 四个基址是同一条业务链（回调是渠道的服务商入口） |
 * | 通用 CRUD 的动作只用 `crudDetailOf`，不在本文件写第二份词表 | 抄错一个字不是编译错误，是某张卡片写成「新建短信模板」却在日志下面 |
 *
 * 五条手写端点各有自己的句子：渠道的两条只回 `status = 1`（与通用 `simpleList`
 * 语义不同），`send-sms` 是命令不是查询，四条回调是收据 —— 套通用词表会得到
 * 「查询短信渠道列表」「新建短信模板」这种既对又没用的标题。
 */
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  defineRouteApp,
  receiveJsonBody,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  crudDetailOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  receiveCrudWriteBody,
  requireLegacyPrincipal,
  type CrudOperation,
  type LegacyCrudMetadata,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import type { SmsModelCode } from './service/sms-read.ts'
import { SmsReadService, type SmsConditions } from './service/sms-read.ts'
import { SmsWriteService } from './service/sms-write.ts'
import { SmsService } from './service/sms-service.ts'

/** 三个 `routeKey`，与 Kotlin 各 Controller 的 `routeKey` 逐字一致。 */
export const SMS_CHANNEL_ROUTE_KEY = '/system/sms-channel'
export const SMS_TEMPLATE_ROUTE_KEY = '/system/sms-template'
export const SMS_LOG_ROUTE_KEY = '/system/sms-log'
export const SMS_CALLBACK_ROUTE_KEY = '/system/sms/callback'

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/**
 * 三个模块 + 回调在接口库里的名字与分栏。
 *
 * 四个基址归「短信」一栏：渠道 / 模板 / 日志是同一组菜单下的三个页面，回调是渠道的
 * 服务商入口（UI 上不出现，但它属于同一条业务链）。按前缀劈成「短信」与
 * 「短信回调」两块，只会让人在接口库里为了找一条回执再翻一栏。
 *
 * `displayName` 是**显示名**，不是路径末段 —— 拼进标题的是「短信模板」，
 * 不是 `sms-template`。
 */
const SMS_DOC_TAG = '短信'
const SMS_CHANNEL_META: LegacyCrudMetadata = { displayName: '短信渠道', tag: SMS_DOC_TAG }
const SMS_TEMPLATE_META: LegacyCrudMetadata = { displayName: '短信模板', tag: SMS_DOC_TAG }
const SMS_LOG_META: LegacyCrudMetadata = { displayName: '短信日志', tag: SMS_DOC_TAG }

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，**相对** `routeKey`。
 *
 * 顺序照抄 Kotlin（`simple-list` / `list` / `list-all` / `list-by-condition` /
 * `list-simple` / `list-all-simple`）。
 */
const SMS_SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
]

/**
 * 三个模块的 `enabledOperations`（契约逐字）。
 *
 * channel **没有 `SIMPLE_LIST`**（见文件头第 1 条）；三个都没有 Excel 能力
 * （`excel: null`，所以 `export-excel` 一族在 JVM 上是 404）。
 */
const CHANNEL_OPERATIONS: readonly CrudOperation[] = [
  'CREATE', 'DELETE', 'DELETE_LIST', 'GET', 'LIST_BY_CONDITION', 'PAGE', 'UPDATE', 'UPSERT',
]
const TEMPLATE_OPERATIONS: readonly CrudOperation[] = [...CHANNEL_OPERATIONS, 'SIMPLE_LIST']
const LOG_OPERATIONS: readonly CrudOperation[] = [...CHANNEL_OPERATIONS, 'SIMPLE_LIST']

/**
 * `/system/sms-channel` 的旧协议路由。
 *
 * 读侧 3 + 2 条（`page`、`get`、两条手写读），`POST list-by-condition`，写侧 5 条。
 * 契约里有、但**一条都不注册**的路径是 `SIMPLE_LIST` 的其余四个别名与
 * Excel 三条 —— 见文件头。
 */
export function smsChannelRouteApp(
  read: SmsReadService,
  write: SmsWriteService,
  sms: SmsService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(SMS_CHANNEL_ROUTE_KEY, (app) =>
    writeEndpoints(
      app
        .get('/page', ({ request, context }) => {
          requireLegacyPrincipal(context)
          const query = searchParamsOf(request)
          // 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
          // `pageNo` → `pageSize` → `crudQueryConditions`。**不要**内联进下面那次调用。
          const pageNo = pageNumberOf(query)
          const pageSize = pageSizeOf(query)
          return read.findPage('smsChannel', pageNo, pageSize, conditionsOf(query))
        }, { detail: crudDetailOf(SMS_CHANNEL_META, 'PAGE') })
        .get('/get', ({ request, context }) => {
          requireLegacyPrincipal(context)
          return read.findOne('smsChannel', legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
        }, { detail: crudDetailOf(SMS_CHANNEL_META, 'GET') })
        // 两条**手写**读：Kotlin `installSmsChannelEndpoints` 把它们都指向
        // `SmsService.findEnabledChannels()`，且**完全不读查询参数**（`r1.py`：
        // `?code=ALIYUN` / `?status=0` / `?pageNo=2&pageSize=1` 都回全部启用渠道）。
        //
        // 它们的 `summary` 也**不**用通用词表的「查询短信渠道列表」：这两条只回
        // `status = 1` 的行，与 `/simple-list` 在别的基址上的语义（通用 `simpleList`）
        // 不同。接口库里写成同一句话，会让调用方以为它也能按 `?status=0` 筛。
        .get('/simple-list', ({ context }) => {
          requireLegacyPrincipal(context)
          return sms.findEnabledChannels()
        }, { detail: { summary: '查询启用中的短信渠道', tags: [SMS_CHANNEL_META.tag] } })
        .get('/list-all-simple', ({ context }) => {
          requireLegacyPrincipal(context)
          return sms.findEnabledChannels()
        }, { detail: { summary: '查询启用中的短信渠道', tags: [SMS_CHANNEL_META.tag] } })
        // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity`
        // = `receiveText()` + `readValue`，所以判据是宽容的 `receiveTextBody`
        // （空体 / `null` / 裸 `text/plain` 都能进），**不是**写侧那条严格通道。
        .post('/list-by-condition', ({ context, rawBody }) => {
          requireLegacyPrincipal(context)
          return read.findListByCondition('smsChannel', receiveTextBody(rawBody))
        }, { detail: crudDetailOf(SMS_CHANNEL_META, 'LIST_BY_CONDITION') }),
      write,
      'smsChannel',
      SMS_CHANNEL_META,
    ),
  )
}

/**
 * `/system/sms-template` 的旧协议路由：六个别名全注册 + `POST /send-sms`。
 *
 * `send-sms` 的请求体走**严格** `receiveJsonBody`（`call.receive<SmsLog>()`）：
 * 空体与裸 `text/plain` 在 JVM 上都是 400 `请求体缺失、格式错误或 Content-Type 不受支持`
 * （`s1.py`），与写侧那三条宽容通道不同。
 */
export function smsTemplateRouteApp(
  read: SmsReadService,
  write: SmsWriteService,
  sms: SmsService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(SMS_TEMPLATE_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('smsTemplate', pageNo, pageSize, conditionsOf(query))
          }, { detail: crudDetailOf(SMS_TEMPLATE_META, 'PAGE') })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne('smsTemplate', legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
          }, { detail: crudDetailOf(SMS_TEMPLATE_META, 'GET') })
          .post('/send-sms', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            return sms.send(context, receiveJsonBody(rawBody, request.headers.get('content-type')))
          }, { detail: { summary: '按模板发送短信', tags: [SMS_TEMPLATE_META.tag] } })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('smsTemplate', receiveTextBody(rawBody))
          }, { detail: crudDetailOf(SMS_TEMPLATE_META, 'LIST_BY_CONDITION') }),
        read,
        'smsTemplate',
        SMS_TEMPLATE_META,
      ),
      write,
      'smsTemplate',
      SMS_TEMPLATE_META,
    ),
  )
}

/**
 * `/system/sms-log` 的旧协议路由：六个别名全注册，没有 `send-sms`。
 *
 * 日志的 `/send-sms` 在 JVM 上是 404（`SmsLogController` 没有覆盖任何端点）——
 * 补一条会让匿名矩阵从 `404|404` 变成 `405|-`。
 */
export function smsLogRouteApp(
  read: SmsReadService,
  write: SmsWriteService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(SMS_LOG_ROUTE_KEY, (app) =>
    writeEndpoints(
      simpleListEndpoints(
        app
          .get('/page', ({ request, context }) => {
            requireLegacyPrincipal(context)
            const query = searchParamsOf(request)
            const pageNo = pageNumberOf(query)
            const pageSize = pageSizeOf(query)
            return read.findPage('smsLog', pageNo, pageSize, conditionsOf(query))
          }, { detail: crudDetailOf(SMS_LOG_META, 'PAGE') })
          .get('/get', ({ request, context }) => {
            requireLegacyPrincipal(context)
            return read.findOne('smsLog', legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
          }, { detail: crudDetailOf(SMS_LOG_META, 'GET') })
          .post('/list-by-condition', ({ context, rawBody }) => {
            requireLegacyPrincipal(context)
            return read.findListByCondition('smsLog', receiveTextBody(rawBody))
          }, { detail: crudDetailOf(SMS_LOG_META, 'LIST_BY_CONDITION') }),
        read,
        'smsLog',
        SMS_LOG_META,
      ),
      write,
      'smsLog',
      SMS_LOG_META,
    ),
  )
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
export function smsCallbackRouteApp(): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(SMS_CALLBACK_ROUTE_KEY, (app) => {
    let configured: AnyElysia = app
    for (const provider of SMS_CALLBACK_PROVIDERS) {
      configured = configured.post(
        `/${provider}`,
        () => true,
        // 匿名标注写在这一行：适配器据此走 `anonymous()` 而不是 `authenticated()`
        // （`defineRouteApp` 从 `app.routes[i].hooks.detail` 反查）。
        //
        // `summary` 展开在同一个对象里而不是再传一次 `detail`：后者会把
        // `anonymous` 覆盖掉，症状是四条回调突然要令牌（服务商那边只会看到 401，
        // 而本仓的用例全绿 —— 它们直接 `new` 工厂、不读 `anonymous` 的消费方）。
        { detail: { ...callbackDetailOf(provider), anonymous: true } },
      )
    }
    return configured
  })
}

/** `SmsCallbackController.kt` 的四个服务商，顺序逐字。 */
const SMS_CALLBACK_PROVIDERS: readonly string[] = ['aliyun', 'tencent', 'huawei', 'qiniu']

/**
 * 四条回调端点的显示名。
 *
 * 用**表**而不是把厂商名 `switch` 进模板串：`aliyun` 拼成「阿里云」不是拼写规则
 * （`tencent` → 「腾讯云」、`qiniu` → 「七牛云」，每个都多一个字），只能查表。
 * 查不到的厂商直接抛错 —— 更可能是「加了第五个服务商却忘了这里是中文名」，
 * 而回落成 `接收aliyun短信回执` 会把这个疏漏一路带到接口库里。
 */
const SMS_CALLBACK_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  aliyun: '阿里云',
  tencent: '腾讯云',
  huawei: '华为云',
  qiniu: '七牛云',
}

function callbackDetailOf(provider: string): LegacyRouteDetail {
  const displayName = SMS_CALLBACK_DISPLAY_NAMES[provider]
  if (displayName === undefined) {
    throw new Error(`短信回调 ${provider} 没有中文名：请在 SMS_CALLBACK_DISPLAY_NAMES 里补一条`)
  }
  return { summary: `接收${displayName}短信回执`, tags: [SMS_DOC_TAG] }
}

/**
 * 六个 `SIMPLE_LIST` 别名（template / log 用，channel 不用 —— 见文件头第 1 条）。
 *
 * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
 * lambda，手抄之后「改了一处漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。
 * `app.routes` 反查出来的仍然是六条独立路由。
 *
 * 六条都**认条件**（`template/list?status=1` 与 `page?status=1` 同集合，
 * 只是顺序不同 —— `r1.py`），条件解析与 `page` 共用 `conditionsOf()`。
 */
function simpleListEndpoints(
  app: AnyElysia,
  read: SmsReadService,
  model: SmsModelCode,
  meta: LegacyCrudMetadata,
): AnyElysia {
  let configured = app
  for (const alias of SMS_SIMPLE_LIST_ALIASES) {
    // 六条走同一段 lambda（Kotlin 那六条也是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
    // 闭包）。`/list-by-condition` 这一条与 `POST /list-by-condition` 是**两条**路由
    // （方法不同），GET 版本走的仍是 `operations.simpleList(conditions)` —— 无需分支。
    configured = configured.get(alias, ({ request, context }) => {
      requireLegacyPrincipal(context)
      return read.findSimpleList(model, conditionsOf(searchParamsOf(request)))
    }, { detail: crudDetailOf(meta, 'SIMPLE_LIST') })
  }
  return configured
}

/**
 * 五条写端点：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 三个模块的清单与语义完全相同（Kotlin 侧就是同一个 `PersistentCrudOperations`），
 * 差别只有「哪个模型」。写三遍的后果不是多 50 行，而是三份会各自漂移的
 * 「哪个方法配哪个路径」。
 *
 * 请求体走 {@link receiveCrudWriteBody}（宽容通道）：这三个模块的写端点在 JVM 上是
 * `call.receiveCrudEntity<T>()` = `receiveText()` + `readValue`，**不看 Content-Type**
 * —— `text/plain`、`application/vnd.api+json`、完全不带 Content-Type 的合法 JSON
 * 都是 200（`v1.py` 逐条实测）。
 *
 * `delete-list` 的 `ids` 只认重复参数：`?ids=1,2` 在 JVM 上是
 * `400 请求参数 ids 格式错误`（`w2.py`），只有 `?ids=1&ids=2` 合法。
 * 前端的 `deleteXxxList()` 正是 `ids.join(',')` —— 补一层逗号切分就等于悄悄修掉
 * 一个前端 bug，而迁移的判据是「同一请求两端同结果」。
 */
function writeEndpoints(
  app: AnyElysia,
  write: SmsWriteService,
  model: SmsModelCode,
  meta: LegacyCrudMetadata,
): AnyElysia {
  return app
    .post('/create', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.create(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'CREATE') })
    .post('/upsert', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.upsert(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPSERT') })
    .put('/update', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return write.update(model, context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPDATE') })
    .delete('/delete', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return write.delete(model, legacyIdentifier(legacySingleParameter(searchParamsOf(request), 'id')))
    }, { detail: crudDetailOf(meta, 'DELETE') })
    .delete('/delete-list', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return write.deleteList(model, legacyIdentifiers(searchParamsOf(request), 'ids'))
    }, { detail: crudDetailOf(meta, 'DELETE_LIST') })
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function pageNumberOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE
}

/**
 * 六别名与 `page` 共用的条件：**每个参数取第一个出现的值**。
 *
 * 与 `id` / `pageNo` / `pageSize` 那类「委托参数」不同：Kotlin 这里是
 * `request.queryParameters.entries().associate { … }`，重复键后覆盖前、净效果是
 * 取第一个且不报错。不做逗号切分、也不在这里解析 —— `values()` 的「按逗号切 /
 * trim / 丢空段」与 `name[]` 回退都在 `parameterConditions` 里（`system-api`），
 * 搬到这里就会出现第二份会分叉的实现。
 *
 * 参数名清单不做白名单：`parameterFilters()` 只认 `queryFields` 里声明过的名字，
 * 其余参数在那边就是「静默忽略」（实测 `?foo=bar` 回全量）。
 */
function conditionsOf(query: URLSearchParams): SmsConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const [name, value] of query.entries()) {
    if (name === 'pageNo' || name === 'pageSize') {
      continue
    }
    if (!(name in conditions)) {
      conditions[name] = [value]
    }
  }
  return conditions
}
