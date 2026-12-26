/**
 * 短信的四个 Controller：渠道、模板、日志、服务商回调 —— **Spring 注解式**（`@Controller`）。
 *
 * ## 端点怎么写
 *
 * 全部走 `@zjarlin/platform-http/backend` 的声明式装饰器（`spring-controller.ts`）：
 * 类上一个 `@Controller()`（**不带前缀** —— 基址由 `createRoutePlugin(routeKey, …)` 的
 * 实例前缀给，`@GetMapping('/page')` 是相对它的路径；两处都写会拼成重复前缀），
 * 方法上一个 `@GetMapping` / `@PostMapping` / `@DeleteMapping`，参数用
 * `@RequestQuery()` / `@Request()` / `@RequestBody(mode)` 标。
 *
 * 装饰器在类原型上盖一张表，宿主用 `installControllers(app, [instance])`（或容器
 * 拿到的实例）把表翻成路由 —— **与手写 Elysia 路由落在同一个 `createRoutePlugin`
 * 实例上**，切面（鉴权、访问日志）与 `app.routes`（OpenAPI、端点判重）一条链。
 *
 * ## 四个类与注入面
 *
 * | Controller | 注入 | 为什么 |
 * | --- | --- | --- |
 * | `SmsChannelController` | 读 + 写 + `SmsService` | 两条手写读走 `SmsService.findEnabledChannels()` |
 * | `SmsTemplateController` | 读 + 写 + `SmsService` | `POST /send-sms` 走 `SmsService.send()` |
 * | `SmsLogController` | 读 + 写 | 没有 `send-sms`（JVM 上 404），也没有手写读 |
 * | `SmsCallbackController` | 无 | 四条匿名回调恒回 `true`，不读库 |
 *
 * ## 三条读通道与两条写通道
 *
 * | 端点 | 通道 | 空体 | `text/plain` + 合法 JSON |
 * | --- | --- | --- | --- |
 * | 五条写（`create` / `upsert` / `update`） | `@RequestBody('crud-write')` | 400 | **200** |
 * | `POST list-by-condition` | `@RequestBody('text')` | **200**（全量） | 200 |
 * | `POST send-sms` | `@RequestBody()`（严格） | 400 | **400** |
 *
 * 三条不能合并：JVM 侧它们是三个不同的入口（`receiveCrudEntity` /
 * `receiveOptionalCrudEntity` / `call.receive<SmsLog>()`），行为确实不同。
 *
 * ## 六个 `SIMPLE_LIST` 别名
 *
 * 注解的 `paths` 可以是数组，但一个 `MappingMeta` 只对应一条 `methodName`；
 * 六个别名必须各自注册成一条独立路由（`routeSpecsOf` 反查也是六条）。
 * 这里用 `@GetMapping` 写六条 —— 与 Kotlin `SIMPLE_LIST_PATHS.forEach` 等价。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  ApiController,
  Controller,
  DeleteMapping,
  GetMapping,
  PostMapping,
  PutMapping,
  Request as RequestDecorator,
  RequestQuery,
  RequestBody,
  createRoutePlugin,
  installControllers,
  type AnyElysia,
} from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  crudDetailOf,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  type CrudOperation,
  type LegacyCrudMetadata,
} from '@zjarlin/system-api/backend'
import type { SmsConditions, SmsModelCode } from '../service/sms-read.ts'
import { SmsReadService } from '../service/sms-read.ts'
import { SmsService } from '../service/sms-service.ts'
import { SmsWriteService } from '../service/sms-write.ts'
import { SMS_CALLBACK_ROUTE_KEY, SMS_CHANNEL_ROUTE_KEY, SMS_LOG_ROUTE_KEY, SMS_TEMPLATE_ROUTE_KEY } from '../route-keys.ts'

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`。 */
const DEFAULT_PAGE_NO = 1
const DEFAULT_PAGE_SIZE = 10

/** 三个模块 + 回调在接口库里的分栏名。 */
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
 * channel **没有 `SIMPLE_LIST`**（见 `route.ts` 文件头第 1 条）；三个都没有 Excel
 * 能力（`excel: null`，所以 `export-excel` 一族在 JVM 上是 404）。
 */
export const CHANNEL_OPERATIONS: readonly CrudOperation[] = [
  'CREATE', 'DELETE', 'DELETE_LIST', 'GET', 'LIST_BY_CONDITION', 'PAGE', 'UPDATE', 'UPSERT',
]
export const TEMPLATE_OPERATIONS: readonly CrudOperation[] = [...CHANNEL_OPERATIONS, 'SIMPLE_LIST']
export const LOG_OPERATIONS: readonly CrudOperation[] = [...CHANNEL_OPERATIONS, 'SIMPLE_LIST']

/** `SmsCallbackController.kt` 的四个服务商，顺序逐字。 */
const SMS_CALLBACK_PROVIDERS: readonly string[] = ['aliyun', 'tencent', 'huawei', 'qiniu']

/**
 * 四条回调端点的显示名。
 *
 * 用**表**而不是把厂商名 `switch` 进模板串：`aliyun` 拼成「阿里云」不是拼写规则
 * （`tencent` → 「腾讯云」、`qiniu` → 「七牛云」，每个都多一个字），只能查表。
 * 查不到的厂商直接抛错 —— 更可能是「加了第五个服务商却忘了这里是中文名」。
 */
const SMS_CALLBACK_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  aliyun: '阿里云',
  tencent: '腾讯云',
  huawei: '华为云',
  qiniu: '七牛云',
}

function callbackDetailOf(provider: string): { summary: string; tags: string[] } {
  const displayName = SMS_CALLBACK_DISPLAY_NAMES[provider]
  if (displayName === undefined) {
    throw new Error(`短信回调 ${provider} 没有中文名：请在 SMS_CALLBACK_DISPLAY_NAMES 里补一条`)
  }
  return { summary: `接收${displayName}短信回执`, tags: [SMS_DOC_TAG] }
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
 * trim / 丢空段」与 `name[]` 回退都在 `parameterConditions` 里（`system-api`）。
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

/**
 * 三条读（`page` / `get` / `list-by-condition`）与五条写（`create` / `upsert` /
 * `update` / `delete` / `delete-list`）的处理器，四类 Controller 共用。
 *
 * 这里用**组合**（一个 helper 对象）而不是继承：四个 Controller 的读侧/写侧
 * 方法体完全相同，但各自基址与模型不同 —— 继承会把「模型」编进类层次，组合让
 * 模型是构造参数（与 Kotlin 的 `PersistentCrudOperations` 同一个位置）。
 */
class SmsCrudSupport {
  constructor(
    private readonly read: SmsReadService,
    private readonly write: SmsWriteService,
    readonly model: SmsModelCode,
    readonly meta: LegacyCrudMetadata,
  ) {}

  page(query: URLSearchParams) {
    // 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
    // `pageNo` → `pageSize` → `crudQueryConditions`。**不要**内联进下面那次调用。
    const pageNo = pageNumberOf(query)
    const pageSize = pageSizeOf(query)
    return this.read.findPage(this.model, pageNo, pageSize, conditionsOf(query))
  }

  get(query: URLSearchParams) {
    return this.read.findOne(this.model, legacyIdentifier(legacySingleParameter(query, 'id')))
  }

  simpleList(query: URLSearchParams) {
    return this.read.findSimpleList(this.model, conditionsOf(query))
  }

  listByCondition(body: Readonly<Record<string, unknown>>) {
    return this.read.findListByCondition(this.model, body)
  }

  create(context: HttpContext, body: Readonly<Record<string, unknown>>) {
    return this.write.create(this.model, context, body)
  }

  upsert(context: HttpContext, body: Readonly<Record<string, unknown>>) {
    return this.write.upsert(this.model, context, body)
  }

  update(context: HttpContext, body: Readonly<Record<string, unknown>>) {
    return this.write.update(this.model, context, body)
  }

  delete(query: URLSearchParams) {
    return this.write.delete(this.model, legacyIdentifier(legacySingleParameter(query, 'id')))
  }

  deleteList(query: URLSearchParams) {
    return this.write.deleteList(this.model, legacyIdentifiers(query, 'ids'))
  }
}

/** 六个 `SIMPLE_LIST` 别名的路由方法体由各 Controller 重复声明，这里统一给一层。 */
function simpleListMeta(meta: LegacyCrudMetadata) {
  return crudDetailOf(meta, 'SIMPLE_LIST')
}

/**
 * `/system/sms-channel`：八条常规 CRUD 端点 + 两条**手写**读。
 *
 * 与模板/日志的差别就是那两条手写读（`/simple-list`、`/list-all-simple`）与
 * 缺掉的 `SIMPLE_LIST` 其余四个别名 —— 见 `route.ts` 文件头。
 */
@Single(ApiController)
@Controller()
export class SmsChannelController extends ApiController {
  readonly routeKey = SMS_CHANNEL_ROUTE_KEY
  readonly routeApp: AnyElysia
  private readonly crud: SmsCrudSupport

  constructor(
    @inject(SmsReadService) read: SmsReadService,
    @inject(SmsWriteService) write: SmsWriteService,
    @inject(SmsService) private readonly sms: SmsService,
  ) {
    super()
    this.crud = new SmsCrudSupport(read, write, 'smsChannel', SMS_CHANNEL_META)
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段
    // `this.crud` 还是 `undefined`（`studio/AGENTS.md` 的第二条硬约束）。
    this.routeApp = createRoutePlugin(SMS_CHANNEL_ROUTE_KEY, (app) => {
      installControllers(app, [this])
      return app
    })
  }

  @GetMapping({ path: '/page', ...crudDetailOf(SMS_CHANNEL_META, 'PAGE') })
  page(@RequestQuery() query: URLSearchParams) {
    return this.crud.page(query)
  }

  @GetMapping({ path: '/get', ...crudDetailOf(SMS_CHANNEL_META, 'GET') })
  get(@RequestQuery() query: URLSearchParams) {
    return this.crud.get(query)
  }

  // 两条**手写**读：Kotlin `installSmsChannelEndpoints` 把它们都指向
  // `SmsService.findEnabledChannels()`，且**完全不读查询参数**。
  //
  // 它们的 `summary` 也**不**用通用词表的「查询短信渠道列表」：这两条只回
  // `status = 1` 的行，与 `/simple-list` 在别的基址上的语义（通用 `simpleList`）
  // 不同。接口库里写成同一句话，会让调用方以为它也能按 `?status=0` 筛。
  @GetMapping({ path: '/simple-list', summary: '查询启用中的短信渠道', tags: [SMS_CHANNEL_META.tag] })
  simpleList() {
    return this.sms.findEnabledChannels()
  }

  @GetMapping({ path: '/list-all-simple', summary: '查询启用中的短信渠道', tags: [SMS_CHANNEL_META.tag] })
  listAllSimple() {
    return this.sms.findEnabledChannels()
  }

  // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity`
  // = `receiveText()` + `readValue`，所以判据是宽容的 `receiveTextBody`
  // （空体 / `null` / 裸 `text/plain` 都能进），**不是**写侧那条严格通道。
  @PostMapping({ path: '/list-by-condition', ...crudDetailOf(SMS_CHANNEL_META, 'LIST_BY_CONDITION') })
  listByCondition(@RequestBody('text') body: Readonly<Record<string, unknown>>) {
    return this.crud.listByCondition(body)
  }

  @PostMapping({ path: '/create', ...crudDetailOf(SMS_CHANNEL_META, 'CREATE') })
  create(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.create(context, body)
  }

  @PostMapping({ path: '/upsert', ...crudDetailOf(SMS_CHANNEL_META, 'UPSERT') })
  upsert(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.upsert(context, body)
  }

  @PutMapping({ path: '/update', ...crudDetailOf(SMS_CHANNEL_META, 'UPDATE') })
  update(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.update(context, body)
  }

  @DeleteMapping({ path: '/delete', ...crudDetailOf(SMS_CHANNEL_META, 'DELETE') })
  remove(@RequestQuery() query: URLSearchParams) {
    return this.crud.delete(query)
  }

  @DeleteMapping({ path: '/delete-list', ...crudDetailOf(SMS_CHANNEL_META, 'DELETE_LIST') })
  removeList(@RequestQuery() query: URLSearchParams) {
    return this.crud.deleteList(query)
  }
}

/**
 * `/system/sms-template`：六个别名全注册，外加 `POST /send-sms`。
 *
 * `send-sms` 的请求体走**严格** `receiveJsonBody`（`call.receive<SmsLog>()`）：
 * 空体与裸 `text/plain` 在 JVM 上都是 400 `请求体缺失、格式错误或 Content-Type 不受支持`
 * （`s1.py`），与写侧那三条宽容通道不同。
 */
@Single(ApiController)
@Controller()
export class SmsTemplateController extends ApiController {
  readonly routeKey = SMS_TEMPLATE_ROUTE_KEY
  readonly routeApp: AnyElysia
  private readonly crud: SmsCrudSupport

  constructor(
    @inject(SmsReadService) read: SmsReadService,
    @inject(SmsWriteService) write: SmsWriteService,
    @inject(SmsService) private readonly sms: SmsService,
  ) {
    super()
    this.crud = new SmsCrudSupport(read, write, 'smsTemplate', SMS_TEMPLATE_META)
    this.routeApp = createRoutePlugin(SMS_TEMPLATE_ROUTE_KEY, (app) => {
      installControllers(app, [this])
      return app
    })
  }

  @GetMapping({ path: '/page', ...crudDetailOf(SMS_TEMPLATE_META, 'PAGE') })
  page(@RequestQuery() query: URLSearchParams) {
    return this.crud.page(query)
  }

  @GetMapping({ path: '/get', ...crudDetailOf(SMS_TEMPLATE_META, 'GET') })
  get(@RequestQuery() query: URLSearchParams) {
    return this.crud.get(query)
  }

  // 六个别名各写一条（`paths` 数组不展开成独立的 `methodName`，见文件头）。
  @GetMapping({ path: '/simple-list', ...simpleListMeta(SMS_TEMPLATE_META) })
  simpleList(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list', ...simpleListMeta(SMS_TEMPLATE_META) })
  list(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-all', ...simpleListMeta(SMS_TEMPLATE_META) })
  listAll(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-by-condition', ...simpleListMeta(SMS_TEMPLATE_META) })
  listByConditionGet(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-simple', ...simpleListMeta(SMS_TEMPLATE_META) })
  listSimple(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-all-simple', ...simpleListMeta(SMS_TEMPLATE_META) })
  listAllSimple(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @PostMapping({ path: '/send-sms', summary: '按模板发送短信', tags: [SMS_TEMPLATE_META.tag] })
  send(@RequestDecorator() context: HttpContext, @RequestBody() body: Readonly<Record<string, unknown>>) {
    return this.sms.send(context, body)
  }

  @PostMapping({ path: '/list-by-condition', ...crudDetailOf(SMS_TEMPLATE_META, 'LIST_BY_CONDITION') })
  listByConditionPost(@RequestBody('text') body: Readonly<Record<string, unknown>>) {
    return this.crud.listByCondition(body)
  }

  @PostMapping({ path: '/create', ...crudDetailOf(SMS_TEMPLATE_META, 'CREATE') })
  create(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.create(context, body)
  }

  @PostMapping({ path: '/upsert', ...crudDetailOf(SMS_TEMPLATE_META, 'UPSERT') })
  upsert(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.upsert(context, body)
  }

  @PutMapping({ path: '/update', ...crudDetailOf(SMS_TEMPLATE_META, 'UPDATE') })
  update(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.update(context, body)
  }

  @DeleteMapping({ path: '/delete', ...crudDetailOf(SMS_TEMPLATE_META, 'DELETE') })
  remove(@RequestQuery() query: URLSearchParams) {
    return this.crud.delete(query)
  }

  @DeleteMapping({ path: '/delete-list', ...crudDetailOf(SMS_TEMPLATE_META, 'DELETE_LIST') })
  removeList(@RequestQuery() query: URLSearchParams) {
    return this.crud.deleteList(query)
  }
}

/**
 * `/system/sms-log`：六个别名 + 五条写，**没有** `send-sms`。
 *
 * 日志的 `/send-sms` 在 JVM 上是 404（`SmsLogController` 没有覆盖任何端点）——
 * 补一条会让匿名矩阵从 `404|404` 变成 `405|-`。
 */
@Single(ApiController)
@Controller()
export class SmsLogController extends ApiController {
  readonly routeKey = SMS_LOG_ROUTE_KEY
  readonly routeApp: AnyElysia
  private readonly crud: SmsCrudSupport

  constructor(
    @inject(SmsReadService) read: SmsReadService,
    @inject(SmsWriteService) write: SmsWriteService,
  ) {
    super()
    this.crud = new SmsCrudSupport(read, write, 'smsLog', SMS_LOG_META)
    this.routeApp = createRoutePlugin(SMS_LOG_ROUTE_KEY, (app) => {
      installControllers(app, [this])
      return app
    })
  }

  @GetMapping({ path: '/page', ...crudDetailOf(SMS_LOG_META, 'PAGE') })
  page(@RequestQuery() query: URLSearchParams) {
    return this.crud.page(query)
  }

  @GetMapping({ path: '/get', ...crudDetailOf(SMS_LOG_META, 'GET') })
  get(@RequestQuery() query: URLSearchParams) {
    return this.crud.get(query)
  }

  @GetMapping({ path: '/simple-list', ...simpleListMeta(SMS_LOG_META) })
  simpleList(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list', ...simpleListMeta(SMS_LOG_META) })
  list(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-all', ...simpleListMeta(SMS_LOG_META) })
  listAll(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-by-condition', ...simpleListMeta(SMS_LOG_META) })
  listByConditionGet(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-simple', ...simpleListMeta(SMS_LOG_META) })
  listSimple(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @GetMapping({ path: '/list-all-simple', ...simpleListMeta(SMS_LOG_META) })
  listAllSimple(@RequestQuery() query: URLSearchParams) {
    return this.crud.simpleList(query)
  }

  @PostMapping({ path: '/list-by-condition', ...crudDetailOf(SMS_LOG_META, 'LIST_BY_CONDITION') })
  listByConditionPost(@RequestBody('text') body: Readonly<Record<string, unknown>>) {
    return this.crud.listByCondition(body)
  }

  @PostMapping({ path: '/create', ...crudDetailOf(SMS_LOG_META, 'CREATE') })
  create(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.create(context, body)
  }

  @PostMapping({ path: '/upsert', ...crudDetailOf(SMS_LOG_META, 'UPSERT') })
  upsert(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.upsert(context, body)
  }

  @PutMapping({ path: '/update', ...crudDetailOf(SMS_LOG_META, 'UPDATE') })
  update(@RequestDecorator() context: HttpContext, @RequestBody('crud-write') body: Readonly<Record<string, unknown>>) {
    return this.crud.update(context, body)
  }

  @DeleteMapping({ path: '/delete', ...crudDetailOf(SMS_LOG_META, 'DELETE') })
  remove(@RequestQuery() query: URLSearchParams) {
    return this.crud.delete(query)
  }

  @DeleteMapping({ path: '/delete-list', ...crudDetailOf(SMS_LOG_META, 'DELETE_LIST') })
  removeList(@RequestQuery() query: URLSearchParams) {
    return this.crud.deleteList(query)
  }
}

/**
 * `/system/sms/callback`：四条**匿名** `POST`，恒回 `true`。
 *
 * 为什么只有四条具体路径：Kotlin 侧是
 * `listOf("aliyun","tencent","huawei","qiniu").forEach { post("/$it") { respond(true) } }`
 * —— 一个 `forEach`，不是通配路由。实测 `/system/sms/callback/nope` 是 **404**
 * （`a1.py`），所以这里也**不要**加 wildcard。四条都是匿名（`allowAnonymous`），
 * 因为短信服务商回调时不会带平台令牌。
 *
 * 零构造参数：回调时不带平台令牌、也不读库（见文件头表格）。
 */
@Single(ApiController)
@Controller()
export class SmsCallbackController extends ApiController {
  readonly routeKey = SMS_CALLBACK_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor() {
    super()
    this.routeApp = createRoutePlugin(SMS_CALLBACK_ROUTE_KEY, (app) => {
      installControllers(app, [this])
      return app
    })
  }

  // 四条各写一行：`paths` 数组不展开成独立路由（见文件头）。
  @PostMapping({ path: '/aliyun', ...callbackDetailOf('aliyun'), anonymous: true })
  aliyun() {
    return true
  }

  @PostMapping({ path: '/tencent', ...callbackDetailOf('tencent'), anonymous: true })
  tencent() {
    return true
  }

  @PostMapping({ path: '/huawei', ...callbackDetailOf('huawei'), anonymous: true })
  huawei() {
    return true
  }

  @PostMapping({ path: '/qiniu', ...callbackDetailOf('qiniu'), anonymous: true })
  qiniu() {
    return true
  }
}
