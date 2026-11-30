/**
 * 四个基址的旧协议路由工厂：`/system/user-message`、`/system/notify-message`（别名）、
 * `/system/notice`、`/system/notify-template`。
 *
 * ## 端点表（`/root/wt-probe/message3/matrix.txt` 逐格实测，120 行）
 *
 * | 端点 | user-message | notify-message | notice | notify-template |
 * | --- | --- | --- | --- | --- |
 * | 六个别名 `GET` | ✓ | ✓ | ✓ | ✓ |
 * | `GET /page` | ✓（**手写**） | ✓（手写） | ✓（通用） | ✓（通用） |
 * | `GET /get` | ✓（**手写**） | ✓（手写） | ✓（通用） | ✓（通用） |
 * | `POST /list-by-condition` | ✓ | ✓ | ✓ | ✓ |
 * | `/create` `/upsert` `/update` `/delete` `/delete-list` | ✓ | ✓ | ✓ | ✓ |
 * | `GET /tabs` `/unread-count` `/get-unread-count` `/get-unread-list` | ✓（手写） | ✓（手写） | **404** | **404** |
 * | `POST /read` `/read-all`、`PUT /update-read` `/update-all-read` | ✓（手写） | ✓（手写） | **404** | **404** |
 * | `POST /publish` | **404** | **404** | ✓（手写） | **404** |
 * | `POST /send-notify` | **404** | **404** | **404** | ✓（手写） |
 * | `export-excel` / `get-import-template` / `import` | **404** | **404** | **404** | **404** |
 *
 * 「只在各自基址存在」的那些**不能顺手补全**：`/system/notice/read` 在 JVM 上是
 * `404|404`，补一条就变成 `405|-`（路径存在、方法不存在），匿名探测据此能读出
 * 「这个端点其实有」。三模型的契约 `excel` 都是 `null`，所以三条 Excel 端点
 * **不注册也不 reserved**。
 *
 * ## 为什么 `/system/notify-message` 是独立的 Controller
 *
 * Kotlin 侧它是 `UserMessage` 契约的 `aliasPaths`，由
 * `LowcodeEntityController.install()` 把同一套端点装到两个 `route.route(...)` 上。
 * TS 适配器按 `routeKey` 做最长前缀匹配、且 `routeAppsOf` 拒绝同一 `routeKey`
 * 被两个 Controller 认领 —— 于是别名只能**换一个 `routeKey`、同一批 Service**。
 * 两个 Controller 的注入面与路由表都相同，差别只有基址字符串。
 *
 * ## 请求体两条通道
 *
 * | 端点族 | 通道 | 空体 | `text/plain` + 合法 JSON |
 * | --- | --- | --- | --- |
 * | 五条写（`create` / `upsert` / `update`） | `receiveCrudWriteBody`（宽容） | 400 | **200** |
 * | `POST list-by-condition` | `receiveTextBody`（宽容） | **200**（全量） | 200 |
 * | `POST send-notify` | `receiveJsonBody`（严格） | 400 | **400** |
 *
 * 前两条与岗位、短信、日志同一处置：写侧是 `call.receiveCrudEntity<T>()` =
 * `receiveText()` + `readValue`，**不看 Content-Type**（182 实测 `text/plain` +
 * 合法 JSON 回 200 并真的建了一行）。`send-notify` 是 `call.receive<T>()`，走
 * Ktor 的 `ContentNegotiation`，所以 `text/plain` 在 JVM 上是 400
 * `请求体缺失、格式错误或 Content-Type 不受支持` —— 两条通道的差别是实测的，
 * 不要「统一成一条更严格/更宽松的」。
 *
 * ## `/page` 的两套参数解析（只对 user-message 一族）
 *
 * `toUserMessagePageQuery` 的逐行顺序就是**报错序**（182 逐条实测）：
 *
 * ```
 * createTime → type → keyword → readStatus → pageNo → pageSize → 服务内分页守卫
 * ```
 *
 * | 请求 | 报错 |
 * | --- | --- |
 * | `?createTime=bad&type=a&type=b` | `createTime`（区间先解析） |
 * | `?type=a&type=b&createTime=bad` | `createTime` |
 * | `?keyword=a&keyword=b&type=a&type=b` | `type` |
 * | `?readStatus=true&readStatus=false` | `readStatus`（重复键） |
 * | `?pageNo=abc&readStatus=abc` | `pageNo`（`readStatus` 非法值不报错） |
 * | `?pageSize=abc&pageNo=abc` | `pageNo` |
 * | `?pageSize=-2` | `offset is too big`（服务内，TS 是 `分页范围非法`） |
 *
 * `readStatus` 在 `/page` 上**永不 400**（重复键除外）：Kotlin 的 `Boolean?`
 * 委托把值交给 `String.toBoolean()`，即「忽略大小写等于 `true`」→ `true`，
 * 其余一切 → `false`。实测 `TRUE` / `TrUe` / `tRuE` 都按已读筛，`true `（带尾空格）
 * 与 `abc` / `1` / 空串都按未读筛。**与 `/list` 不同源**：六个别名上的
 * `readStatus` 走契约的 `convertToStrictBoolean`，`TRUE` 就是 400。
 *
 * ## 接口文档字段（`summary` / `tags`）
 *
 * 74 条 operation 每条都声明了 `{ detail: { summary, tags } }`：接口库把
 * operation 变成卡片时，`summary` 是标题、`tags` 是分栏。不声明时标题回落成
 * `operationId`（`get_system_user_message_page`），分栏回落成路径前两段
 * （于是别名与主基址被劈成两栏）。
 *
 * 两条约定：
 *
 * | 约定 | 为什么 |
 * | --- | --- |
 * | 分栏**只有** {@link MESSAGE_DOC_TAG} 一个词 | 四个基址在 UI 上是同一组菜单，切两栏只会让人找两遍 |
 * | 通用 CRUD 的十二个动作只用 `crudDetailOf`，不在本文件写第二份词表 | 抄错一个字不是编译错误，是某张卡片写成「新建公告」却在用户消息下面 |
 *
 * 手写端点（`/tabs` `/unread-count` `/read` …）各有自己的句子：它们做的是件
 * 不一样的事，套通用词表会得到「查询用户消息」这种既对又没用的标题。
 */
import { platformError, visitTenantIdOf, userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  crudDetailOf,
  crudRouteSpecs,
  legacyIdentifier,
  legacyIdentifiers,
  legacyOptionalInt,
  legacySingleParameter,
  queryDateTimeRange,
  receiveCrudWriteBody,
  requireLegacyPrincipal,
  type LegacyCrudMetadata,
  type ParameterConditions,
} from '@zjarlin/system-api/backend'
import {
  defineRouteApp,
  receiveJsonBody,
  receiveTextBody,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
  ALL_MESSAGE_TYPE,
  DEFAULT_PAGE_SIZE,
  resolveMessageTypes,
  SUPER_ADMIN_ROLE_CODE,
  type UserMessagePageQuery,
} from './model/message-model.ts'
import { MessageReadService } from './service/message-read.ts'
import { MessageWriteService } from './service/message-write.ts'

/** `/system/user-message`，与 Kotlin `UserMessageController.routeKey` 逐字一致。 */
export const USER_MESSAGE_ROUTE_KEY = '/system/user-message'

/** `/system/notify-message`：`UserMessage` 契约的 `aliasPaths[0]`。 */
export const NOTIFY_MESSAGE_ROUTE_KEY = '/system/notify-message'

/** `/system/notice`，与 Kotlin `NoticeController.routeKey` 逐字一致。 */
export const NOTICE_ROUTE_KEY = '/system/notice'

/** `/system/notify-template`，与 Kotlin `NotifyTemplateController.routeKey` 逐字一致。 */
export const NOTIFY_TEMPLATE_ROUTE_KEY = '/system/notify-template'

/**
 * `SIMPLE_LIST_PATHS` 的六个别名，**相对** `routeKey`。
 *
 * 顺序照抄 Kotlin（`simple-list` / `list` / `list-all` / `list-by-condition` /
 * `list-simple` / `list-all-simple`）。`/list-by-condition` 这一条与
 * `POST /list-by-condition` 是**两条**路由（方法不同），GET 版本走的仍是
 * `operations.simpleList(conditions)` —— 不是条件查询。
 */
const SIMPLE_LIST_ALIASES: readonly string[] = [
  '/simple-list', '/list', '/list-all', '/list-by-condition', '/list-simple', '/list-all-simple',
]

/**
 * 三个模型都开了满 CRUD 九项。
 *
 * `userMessage` 的契约 `enabledOperations` 里**没有 `GET` / `PAGE`**
 * （`CREATE,DELETE,DELETE_LIST,LIST_BY_CONDITION,SIMPLE_LIST,UPDATE,UPSERT`），
 * 那两个是 `UserMessageController.installUserMessageEndpoints()` 手写装上去的。
 * 这里仍然把九项都注册，因为路由表只关心「路径在不在」——`get` / `page` 由
 * {@link userMessageEndpoints} 自己装，不走 `crudRouteSpecs`。
 */
const CRUD_OPERATIONS = [
  'CREATE', 'UPSERT', 'UPDATE', 'DELETE', 'DELETE_LIST', 'GET', 'PAGE', 'SIMPLE_LIST', 'LIST_BY_CONDITION',
] as const

/** `CrudController` 的 `pageNo ?: 1` / `pageSize ?: 10`（那两个 `?:` 就在源码里）。 */
const DEFAULT_PAGE_NO = 1

/**
 * 四个基址在接口库里的名字与分栏。
 *
 * 四个都归「消息通知」一栏：站内信、公告、通知模板在 UI 上是同一组菜单，
 * 而 `/system/notify-message` 与 `/system/user-message` 本来就是同一张表的两个入口
 * （契约 `aliasPaths`）。按前缀把别名劈成单独一栏，只会让人在接口库里找两遍。
 *
 * `displayName` 是**显示名**，不是路径末段 —— 拼进标题的是「用户消息」，
 * 不是 `user-message`。别名与主基址共用同一个 `displayName`：同一批端点、
 * 同一张表，标题也不该有两个叫法。
 */
const MESSAGE_DOC_TAG = '消息通知'
const USER_MESSAGE_META: LegacyCrudMetadata = { displayName: '用户消息', tag: MESSAGE_DOC_TAG }
const NOTICE_META: LegacyCrudMetadata = { displayName: '公告', tag: MESSAGE_DOC_TAG }
const NOTIFY_TEMPLATE_META: LegacyCrudMetadata = { displayName: '通知模板', tag: MESSAGE_DOC_TAG }

// ── /system/user-message（+ /system/notify-message 别名）─────────────────────

/**
 * `/system/user-message` 与 `/system/notify-message` 的完整路由。
 *
 * 两个基址用**同一个工厂**：Kotlin 侧就是 `contract.aliasPaths.forEach { … }`
 * 把同一套 `installCrud()` + `installEndpoints()` 装两遍。手抄一遍第二个基址只会在
 * 「改了一个漏了另一个」时悄悄漂移，而那正是别名最容易出事的地方。
 */
export function userMessageRouteApp(
  read: MessageReadService,
  write: MessageWriteService,
  routeKey: string = USER_MESSAGE_ROUTE_KEY,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(routeKey, (app) =>
    messageCommandEndpoints(
      userMessageReadEndpoints(
        crudEndpoints(app, {
          simpleList: (query, context) =>
            read.findSimpleList(conditionsOf(query), visitTenantOf(context)),
          listByCondition: (body, context) =>
            read.findListByCondition(body, visitTenantOf(context)),
          create: (context, body) => write.create('userMessage', context, body),
          upsert: (context, body) => write.upsert('userMessage', context, body),
          update: (context, body) => write.update('userMessage', context, body),
          remove: (id, context) => write.delete('userMessage', id, visitTenantOf(context)),
          removeList: (ids, context) => write.deleteList('userMessage', ids, visitTenantOf(context)),
        }, USER_MESSAGE_META),
        read,
        USER_MESSAGE_META,
      ),
      read,
      write,
      USER_MESSAGE_META,
    ),
  )
}

/**
 * 手写的九个读端点（`MessageServiceImpl` 那一批）。
 *
 * `page` / `get` 在契约里**不存在**（`enabledOperations` 没有 `GET`/`PAGE`），
 * 它们是 `UserMessageController` 自己装的，所以形状与通用 CRUD 不同：
 *
 * ```
 * GET /page           → 17 键、可空键给 null、一个 *_dictText 都没有
 * GET /list           → 可空键整键缺席、三个 *_dictText 有
 * ```
 *
 * 越权边界：`userId` 与 `tenantId` **一律来自登录主体**，同名查询参数被完全忽略。
 */
function userMessageReadEndpoints(
  app: AnyElysia,
  read: MessageReadService,
  meta: LegacyCrudMetadata,
): AnyElysia {
  // `page` / `get` 虽然是**手写**的（契约 `enabledOperations` 里没有 `PAGE` / `GET`），
  // 但它们的**动作**与通用 CRUD 的那两条是同一件事 —— 所以 `summary` 仍走
  // `crudDetailOf` 的词表，不在这里手写第二句「分页查询用户消息」。
  return app
    .get('/page', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return read.page(userMessagePageQueryOf(new URL(request.url).searchParams, context))
    }, { detail: crudDetailOf(meta, 'PAGE') })
    .get('/get', ({ request, context }) => {
      requireLegacyPrincipal(context)
      const query = new URL(request.url).searchParams
      const id = legacyIdentifier(legacySingleParameter(query, 'id'))
      // `type` 在 `id` **之后**解析：`?id=abc&type=a&type=b` 在 182 上报的是
      // `请求参数 id 格式错误`（`id` 那一行在 `type` 之前）。
      const types = resolveMessageTypes(
        legacySingleParameter(query, 'type') ?? ALL_MESSAGE_TYPE,
      )
      return read.findMessage(id, currentUserId(context), visitTenantOf(context), types)
    }, { detail: crudDetailOf(meta, 'GET') })
    .get('/tabs', ({ context }) => {
      const principal = requireLegacyPrincipal(context)
      return read.findTabs(
        String(principal.userId),
        visitTenantOf(context),
        principal.roles.includes(SUPER_ADMIN_ROLE_CODE),
      )
    }, { detail: { summary: '查询消息页签', tags: [meta.tag] } })
    .get('/unread-count', ({ request, context }) => {
      requireLegacyPrincipal(context)
      const types = resolveMessageTypes(
        legacySingleParameter(new URL(request.url).searchParams, 'type') ?? ALL_MESSAGE_TYPE,
      )
      return read.countUnread(currentUserId(context), visitTenantOf(context), types)
    }, { detail: { summary: '统计未读条数', tags: [meta.tag] } })
    // `get-unread-count` 与 `unread-count` 的唯一差别：`types` 恒 `null`（不看 `?type=`）。
    .get('/get-unread-count', ({ context }) => {
      requireLegacyPrincipal(context)
      return read.countUnread(currentUserId(context), visitTenantOf(context), null)
    }, { detail: { summary: '统计未读条数（不限类型）', tags: [meta.tag] } })
    .get('/get-unread-list', ({ request, context }) => {
      requireLegacyPrincipal(context)
      const size = legacyOptionalInt(
        legacySingleParameter(new URL(request.url).searchParams, 'size'),
        'size',
      )
      return read.findUnreadList(currentUserId(context), visitTenantOf(context), size)
    }, { detail: { summary: '查询未读消息', tags: [meta.tag] } })
}

/** 手写的四条已读命令（`POST /read` `/read-all`、`PUT /update-read` `/update-all-read`）。 */
function messageCommandEndpoints(
  app: AnyElysia,
  read: MessageReadService,
  write: MessageWriteService,
  meta: LegacyCrudMetadata,
): AnyElysia {
  return app
    .post('/read', ({ request, context }) => {
      requireLegacyPrincipal(context)
      const query = new URL(request.url).searchParams
      const id = legacyIdentifier(legacySingleParameter(query, 'id'))
      const types = resolveMessageTypes(
        legacySingleParameter(query, 'type') ?? ALL_MESSAGE_TYPE,
      )
      const userId = currentUserId(context)
      return write.markRead(id, userId, visitTenantOf(context), types, userId)
    }, { detail: { summary: '标记单条已读', tags: [meta.tag] } })
    .post('/read-all', ({ request, context }) => {
      requireLegacyPrincipal(context)
      const types = resolveMessageTypes(
        legacySingleParameter(new URL(request.url).searchParams, 'type') ?? ALL_MESSAGE_TYPE,
      )
      const userId = currentUserId(context)
      return write.markAllRead(userId, visitTenantOf(context), types, userId)
    }, { detail: { summary: '全部标记已读', tags: [meta.tag] } })
    .put('/update-read', ({ request, context }) => {
      requireLegacyPrincipal(context)
      // `?ids=1,2` 是 **400**（每个取值各转一个 `Long`，逗号不是分隔符），
      // 只有 `?ids=1&ids=2` 合法 —— 与岗位、日志同一处置，不要在这里补切分。
      const ids = legacyIdentifiers(new URL(request.url).searchParams, 'ids')
      const userId = currentUserId(context)
      return write.markIdsRead(ids, userId, visitTenantOf(context), userId)
    }, { detail: { summary: '按编号批量标记已读', tags: [meta.tag] } })
    .put('/update-all-read', async ({ context }) => {
      requireLegacyPrincipal(context)
      const userId = currentUserId(context)
      // Kotlin 调用 `markAllRead(...)` 之后**恒回 `true`**（丢弃受影响行数）：
      // 与 `POST /read-all` 回行数的差别是实测的，不是笔误。
      await write.markAllRead(userId, visitTenantOf(context), null, userId)
      return true
    }, { detail: { summary: '全部标记已读并返回布尔', tags: [meta.tag] } })
}

/**
 * `UserMessagePageInput` 的逐字段解析，顺序即报错序。
 *
 * `pageNo` / `pageSize` 用 `legacyOptionalInt`（重复键 / 空串 / 越界都是 400），
 * `readStatus` 走 {@link lenientBooleanOf}（永不 400），其余三个是委托参数。
 */
function userMessagePageQueryOf(query: URLSearchParams, context: HttpContext): UserMessagePageQuery {
  const [createTimeStart, createTimeEnd] = queryDateTimeRange(query, 'createTime')
  const type = legacySingleParameter(query, 'type')
  const keyword = legacySingleParameter(query, 'keyword')
  const readStatus = lenientBooleanOf(legacySingleParameter(query, 'readStatus'))
  const pageNo = legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
  const pageSize = legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
    ?? DEFAULT_PAGE_SIZE
  return {
    userId: currentUserId(context),
    tenantId: visitTenantOf(context),
    types: resolveMessageTypes(type ?? ALL_MESSAGE_TYPE),
    keyword,
    readStatus,
    createTimeStart: createTimeStart ?? null,
    createTimeEnd: createTimeEnd ?? null,
    pageNo,
    pageSize,
  }
}

/**
 * `/page` 上的 `readStatus`：`String.toBoolean()` 的语义 —— **忽略大小写等于
 * `true`** 才算已读，其余一切（含空串、`1`、`abc`、带空格）都算未读。
 *
 * 与六个别名上的 `readStatus`（契约 `convertToStrictBoolean`，`TRUE` 就是 400）
 * **不是同一条判据**：合并之后要么让 `/page` 开始 400（前端一直在传
 * `readStatus=true/false`，只是没人传过 `TRUE`），要么让 `/list` 把
 * `?readStatus=abc` 从 400 变成「按未读筛」。
 */
function lenientBooleanOf(raw: string | null): boolean | null {
  if (raw === null) {
    return null
  }
  return raw.toLowerCase() === 'true'
}

// ── /system/notice ─────────────────────────────────────────────────────────

/** `/system/notice`：满 CRUD + 手写 `POST /publish`。 */
export function noticeRouteApp(
  read: MessageReadService,
  write: MessageWriteService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(NOTICE_ROUTE_KEY, (app) =>
    crudEndpoints(
      app.post('/publish', ({ request, context }) => {
        requireLegacyPrincipal(context)
        return write.publish(
          context,
          legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, 'id')),
        )
      }, { detail: { summary: '发布公告', tags: [NOTICE_META.tag] } }),
      {
        simpleList: (query, context) =>
          read.findNoticeSimpleList(conditionsOf(query), visitTenantOf(context)),
        page: (pageNo, pageSize, query, context) =>
          read.findNoticePage(pageNo, pageSize, conditionsOf(query), visitTenantOf(context)),
        get: (id, context) => read.findNotice(id, visitTenantOf(context)),
        listByCondition: (body, context) =>
          read.findNoticeListByCondition(body, visitTenantOf(context)),
        create: (context, body) => write.create('notice', context, body),
        upsert: (context, body) => write.upsert('notice', context, body),
        update: (context, body) => write.update('notice', context, body),
        remove: (id, context) => write.delete('notice', id, visitTenantOf(context)),
        removeList: (ids, context) => write.deleteList('notice', ids, visitTenantOf(context)),
      },
      NOTICE_META,
    ),
  )
}

// ── /system/notify-template ────────────────────────────────────────────────

/** `/system/notify-template`：满 CRUD + 手写 `POST /send-notify`。 */
export function notifyTemplateRouteApp(
  read: MessageReadService,
  write: MessageWriteService,
): RouteApp<HttpContext> {
  return defineRouteApp<HttpContext>(NOTIFY_TEMPLATE_ROUTE_KEY, (app) =>
    crudEndpoints(
      app.post('/send-notify', ({ context, rawBody, request }) => {
        requireLegacyPrincipal(context)
        // 这里**是**严格通道：`call.receive<T>()` 走 `ContentNegotiation`，
        // `text/plain` + 合法 JSON 在 JVM 上回 400（`p9.py` 实测）。
        return write.sendNotify(
          context,
          receiveJsonBody(rawBody, request.headers.get('content-type')),
        )
      }, { detail: { summary: '发送通知', tags: [NOTIFY_TEMPLATE_META.tag] } }),
      {
        simpleList: (query, context) =>
          read.findTemplateSimpleList(conditionsOf(query), visitTenantOf(context)),
        page: (pageNo, pageSize, query, context) =>
          read.findTemplatePage(pageNo, pageSize, conditionsOf(query), visitTenantOf(context)),
        get: (id, context) => read.findTemplate(id, visitTenantOf(context)),
        listByCondition: (body, context) =>
          read.findTemplateListByCondition(body, visitTenantOf(context)),
        create: (context, body) => write.create('notifyTemplate', context, body),
        upsert: (context, body) => write.upsert('notifyTemplate', context, body),
        update: (context, body) => write.update('notifyTemplate', context, body),
        remove: (id, context) => write.delete('notifyTemplate', id, visitTenantOf(context)),
        removeList: (ids, context) => write.deleteList('notifyTemplate', ids, visitTenantOf(context)),
      },
      NOTIFY_TEMPLATE_META,
    ),
  )
}

// ── 通用 CRUD 的十四个端点 ─────────────────────────────────────────────────

/** 一个基址的 CRUD 实现（每个基址只填自己那几个动作）。 */
interface CrudHandlers {
  readonly simpleList: (
    query: URLSearchParams,
    context: HttpContext,
  ) => Promise<unknown>
  /** 只有 `PAGE` 在契约里的模型才给；`user-message` 的 `page` 是手写的。 */
  readonly page?: (
    pageNo: number,
    pageSize: number,
    query: URLSearchParams,
    context: HttpContext,
  ) => Promise<unknown>
  /** 同上：`user-message` 的 `get` 是手写的。 */
  readonly get?: (id: string, context: HttpContext) => Promise<unknown>
  readonly listByCondition: (
    body: Readonly<Record<string, unknown>>,
    context: HttpContext,
  ) => Promise<unknown>
  readonly create: (context: HttpContext, body: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly upsert: (context: HttpContext, body: Readonly<Record<string, unknown>>) => Promise<unknown>
  readonly update: (context: HttpContext, body: Readonly<Record<string, unknown>>) => Promise<number>
  readonly remove: (id: string, context: HttpContext) => Promise<boolean>
  readonly removeList: (ids: readonly string[], context: HttpContext) => Promise<boolean>
}

/**
 * 十四个通用 CRUD 端点（六个别名 + `page` + `get` + `POST list-by-condition`
 * + 五条写）。
 *
 * `page` / `get` 只有给了 `handlers.page` / `handlers.get` 才注册 —— `user-message`
 * 那两个由 {@link userMessageReadEndpoints} 装（契约里根本没有 `PAGE` / `GET`），
 * 在这里再注册一条会让 Elysia 得到同一 `(方法, 路径)` 的两条路由。
 *
 * ## `meta` 只经 `crudDetailOf` 变成 `summary` + `tags`
 *
 * 十四个端点的**动作**在四个基址上完全一样（新建 / 分页查询 / 六个别名…），变的只有
 * 对象。让这个辅助函数自己给每个调用点写一句话，等于把同一份动作词表抄四遍 ——
 * 而抄错一个字不是编译错误，是接口库里某张卡片写成「新建公告」却在用户消息下面。
 * 所以动作词表只有一份（`system-api` 的 {@link crudDetailOf}），这里只穿针。
 */
function crudEndpoints(
  app: AnyElysia,
  handlers: CrudHandlers,
  meta: LegacyCrudMetadata,
): AnyElysia {
  let configured = installSimpleListAliases(app, handlers.simpleList, meta)
  if (handlers.page !== undefined && handlers.get !== undefined) {
    const page = handlers.page
    const get = handlers.get
    configured = configured
      .get('/page', ({ request, context }) => {
        requireLegacyPrincipal(context)
        const query = new URL(request.url).searchParams
        // ⚠️ 三条 `const` 的顺序就是 `CrudController.page` 的逐行顺序：
        // `pageNo` → `pageSize` → `crudQueryConditions`。内联之后条件会先解析，
        // 而 JVM 是先解析两个分页参数（`?pageNo=abc&status=abc` 报 `pageNo`）。
        const pageNo = pageNumberOf(query)
        const pageSize = pageSizeOf(query)
        return page(pageNo, pageSize, query, context)
      }, { detail: crudDetailOf(meta, 'PAGE') })
      .get('/get', ({ request, context }) => {
        requireLegacyPrincipal(context)
        return get(
          legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, 'id')),
          context,
        )
      }, { detail: crudDetailOf(meta, 'GET') })
  }
  return configured
    // `POST list-by-condition` 是**读**：Kotlin 走 `receiveOptionalCrudEntity`
    // = `receiveText()` + `readValue`，空体 / `null` 等于「不带条件」（全量），
    // 所以判据是宽容的 `receiveTextBody`，**不是**写侧那条严格通道。
    .post('/list-by-condition', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return handlers.listByCondition(receiveTextBody(rawBody), context)
    }, { detail: crudDetailOf(meta, 'LIST_BY_CONDITION') })
    // 五条写先鉴权、再读体：无令牌 + 坏 JSON 在 JVM 上是 401 而不是 400，
    // 否则错误文案会泄露「这个端点存在」。
    .post('/create', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return handlers.create(context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'CREATE') })
    .post('/upsert', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return handlers.upsert(context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPSERT') })
    .put('/update', ({ context, rawBody }) => {
      requireLegacyPrincipal(context)
      return handlers.update(context, receiveCrudWriteBody(rawBody))
    }, { detail: crudDetailOf(meta, 'UPDATE') })
    .delete('/delete', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return handlers.remove(
        legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, 'id')),
        context,
      )
    }, { detail: crudDetailOf(meta, 'DELETE') })
    .delete('/delete-list', ({ request, context }) => {
      requireLegacyPrincipal(context)
      return handlers.removeList(
        legacyIdentifiers(new URL(request.url).searchParams, 'ids'),
        context,
      )
    }, { detail: crudDetailOf(meta, 'DELETE_LIST') })
}

/**
 * 六个 `SIMPLE_LIST` 别名。
 *
 * 循环注册而不是抄六遍：Kotlin 那六条是 `SIMPLE_LIST_PATHS.forEach` 里的同一个
 * lambda，手抄之后「改了一处漏了五处」不会报错、只会让某个别名悄悄走旧逻辑。
 * `app.routes` 反查出来的仍是六条独立路由（Elysia 按 `(方法, 完整路径)` 登记）。
 */
function installSimpleListAliases(
  app: AnyElysia,
  simpleList: (query: URLSearchParams, context: HttpContext) => Promise<unknown>,
  meta: LegacyCrudMetadata,
): AnyElysia {
  let configured = app
  for (const alias of SIMPLE_LIST_ALIASES) {
    configured = configured.get(alias, ({ request, context }) => {
      requireLegacyPrincipal(context)
      return simpleList(new URL(request.url).searchParams, context)
    }, { detail: crudDetailOf(meta, 'SIMPLE_LIST') })
  }
  return configured
}

// ── 参数与上下文 ───────────────────────────────────────────────────────────

/** `CrudController` 的 `pageNo ?: 1`；重复键 / 空串 / 越界都是 400。 */
function pageNumberOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageNo'), 'pageNo') ?? DEFAULT_PAGE_NO
}

/** `CrudController` 的 `pageSize ?: 10`；同上三条边界。 */
function pageSizeOf(query: URLSearchParams): number {
  return legacyOptionalInt(legacySingleParameter(query, 'pageSize'), 'pageSize')
    ?? DEFAULT_PAGE_SIZE
}

/**
 * 六个别名 / `page` 共用的条件：**每个键的全部取值**，去掉 `pageNo` / `pageSize`。
 *
 * Kotlin 是 `request.queryParameters.entries().filterNot { … }.associate { it.key to it.value }`
 * —— 每个键出现一次、值是该键的**全部**取值。所以这里按 `keys()` 去重后
 * `getAll()`：写成 `for (const [name, value] of query.entries())` 会让重复键
 * 变成「最后一次覆盖」，而 `parameterValues` 取的是切分后的**第一个** ——
 * `?title=PUB&title=UPD` 在 182 上按 `PUB` 过滤（实测），覆盖写法会按 `UPD`。
 *
 * 不做逗号切分、也不在这里解析：`values()` 的「按逗号切 / trim / 丢空段」与
 * `name[]` 回退都在 `system-api` 的 `parameterValues` 里，搬到这里就是第二份。
 */
function conditionsOf(query: URLSearchParams): ParameterConditions {
  const conditions: Record<string, readonly string[]> = {}
  for (const name of new Set(query.keys())) {
    if (name === 'pageNo' || name === 'pageSize') {
      continue
    }
    conditions[name] = query.getAll(name)
  }
  return conditions
}

/** 登录用户编号（`context.userId`）。调用点都先过了 `requireLegacyPrincipal`。 */
function currentUserId(context: HttpContext): string {
  const userId = userIdOf(context)
  if (userId === null) {
    // 与 Kotlin 的 `context.userId ?: throw AuthorizationException()` 同一处置：
    // 走到这里说明鉴权层与这里看到的上下文不是同一份。
    throw platformError('authentication', '未登录或令牌已失效')
  }
  return String(userId)
}

/** 本次访问的租户（`visit-tenant-id`），十进制字符串（19 位编号不过 `Number`）。 */
function visitTenantOf(context: HttpContext): string | null {
  const tenantId = visitTenantIdOf(context)
  return tenantId === null ? null : String(tenantId)
}

/**
 * 三个模型的端点表（只为 `reserved` 与用例提供「应该有哪几条」）。
 *
 * `excel` 一个都不传：三模型契约的 `excel` 都是 `null`，所以
 * `export-excel` / `get-import-template` / `import` 在 JVM 上是 **404**，
 * 既不能注册、也不能进 `reserved`（那会变成 `405|-`）。
 *
 * `metadata` 传的是 `userMessage` 那一份：这张表**只**以 `USER_MESSAGE_ROUTE_KEY`
 * 为基址（注释里的「三个模型」指三种表的**读投影**都走同一批 Service，而端点账
 * 只记 `/system/user-message` 这一份 —— 别名、公告、模板由各自工厂从 `app.routes`
 * 反查）。传别的那份会让端点账与接口文档对同一个基址读到两个名字。
 */
export const MESSAGE_CRUD_ROUTES = crudRouteSpecs(USER_MESSAGE_ROUTE_KEY, {
  operations: CRUD_OPERATIONS,
  metadata: USER_MESSAGE_META,
})
