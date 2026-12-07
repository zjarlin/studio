/**
 * `/memory/**` 的旧协议路由（随心记）。
 *
 * 端点数与旧插件 `backend/src/routes` 的 axum 路由表逐条对齐：收件与整理 14 条、
 * 任务 3 条、空间 6 条、秘密 3 条、SSH 8 条、图谱/检索 17 条，另加 1 条匿名分享页。
 *
 * ## 形状约定
 *
 * - 身份只从宿主上下文来（`visitTenantIdOf` / `userIdOf`），请求体里的 `tenantId`
 *   一律忽略 —— 旧插件也是「host 注入，浏览器不能指定」。
 * - 成功一律返回**裸对象**，由宿主信封包 `data`；失败走宿主信封的 `{code,msg,data:null}`
 *   （`failureError()`）。旧插件给的是 `{error}` + 真 HTTP 状态，那在本仓的
 *   `/admin-api` 上是**不可见**的：任何非 `rawResponse` 的返回值都会被包成
 *   `code:0`，前端按成功处理。错误通道必须与全仓一致，文案沿用旧插件原文。
 * - 排序参数沿用旧协议的查询串（`spaceId` / `query` / `status` / `offset` / `limit`
 *   / `distinct`），不是 JSON 体。
 */
import { platformError, visitTenantIdOf, userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  rawRouteResponse,
  ROUTE_BUSINESS_CODE,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { NODE_KINDS, SOURCE_ORIGINS } from '../../shared/index.ts'
import type {
  AttachmentDraft,
  ActivationRequest,
  CaptureRequest,
  NodeKind,
  ImportRequest,
  MemberDraft,
  NodeDraft,
  RecallRequest,
  ReviewRequest,
  RouteRequest,
  RollbackRequest,
  SearchRequest,
  SecretGrant,
  ShareRequest,
  SourceUpdate,
  SpaceDraft,
  SourceOrigin,
  SshHostDraft,
  SshImportDraft,
  TaskFailure,
  TaskSubmission,
  VisibilityRequest,
} from '../../shared/index.ts'
import {
  isMemoryFailure,
  type MemoryFailure,
} from '../service/errors.ts'
import { MemoryCore } from '../service/memory-core.ts'
import { MemoryService, type MemoryActor } from '../service/memory-service.ts'
import { renderSharedPage } from '../store/share.ts'

/** 与旧插件同一前缀。 */
const MEMORY_ROUTE_KEY = '/memory'
/** 接口库分栏名（一个领域一块，不按资源拆散）。 */
const MEMORY_TAG = '随心记'

/**
 * 文档字段。
 *
 * `summary` 逐条写业务含义而不是「GET 某资源」：接口库是给对接方看的，
 * 「查询来源详情」比「GET /memory/sources/{id}」多一次翻译成本。
 */
function doc(summary: string): { summary: string; tags: string[] } {
  return { summary, tags: [MEMORY_TAG] }
}

/** 旧插件的 503 文案：`storage` 分支对外只说这一句（具体原因进日志）。 */
const STORAGE_UNAVAILABLE = '存储暂不可用，请稍后重试'

/**
 * 把 `MemoryFailure` 翻成宿主信封的错误。
 *
 * ## 为什么不再回裸 `{error}`
 *
 * 旧插件是独立的 axum 服务，错误体是 `{error}` + 真 HTTP 状态（400/403/404/409/503）。
 * 本仓的 `/admin-api` 有一条**统一信封**：任何非 `rawResponse` 的返回值都会被
 * `successEnvelope()` 包成 `{"code":0,"msg":"","data":…}`。如果这里仍然返回
 * `{error}`，客户端拿到的是 `code:0` 的「成功」响应，失败提示条永远不出现 ——
 * 实测（`POST /memory/capture` 缺密钥）返回
 * `{"code":0,"msg":"","data":{"error":"存储暂不可用，请稍后重试"}}`，而 Axios
 * 拦截器按 `code === 0` 判成功，页面把 `data` 当业务对象继续算。
 *
 * 所以这里改走宿主自己的两个错误通道，形状与全仓其它端点一致：
 *
 * | 旧状态 | 宿主形状 | 前端怎么拿到 |
 * | --- | --- | --- |
 * | 400/403/404/409 | `platformError` → `{code,msg,data:null}` | 拦截器非 0 分支弹 `msg` |
 * | 503 | 业务码 `503`（`ROUTE_BUSINESS_CODE` 符号） | 同上；`platformError` 的闭集没有 503 |
 *
 * 文案逐字保留旧插件的 `IntoResponse`（`access.rs`），只有错误**通道**变了。
 */
function failureError(failure: MemoryFailure): Error {
  switch (failure.kind) {
    case 'input': return platformError('validation', failure.message)
    case 'access': return platformError('authorization', failure.message)
    case 'missing': return platformError('notFound', failure.message)
    case 'stale': return platformError('conflict', failure.message)
    case 'storage': {
      // `platformError` 的 kind 是闭集（400/401/403/404/409），没有 503。
      // 用 `platform-http` 与适配器共用的业务码符号：`onError` 会把它序列化进
      // 载荷的 `businessCode`，适配器再按同一个符号还原成 `{code:503,msg}`。
      return Object.assign(new Error(STORAGE_UNAVAILABLE), {
        [ROUTE_BUSINESS_CODE]: 503,
      })
    }
  }
}

/** 处理器统一包装：`MemoryFailure` → 宿主信封错误；其余异常照常冒（500 由宿主日志兜底）。 */
async function guard(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run()
  } catch (error) {
    if (isMemoryFailure(error)) {
      if (error.kind === 'storage') console.error('[memory] storage failure:', error.message)
      throw failureError(error)
    }
    throw error
  }
}

/** 当前调用的身份；缺租户或用户时按 401 处理（宿主切面已挡过一层）。 */
function actorOf(context: HttpContext): MemoryActor {
  const tenant = visitTenantIdOf(context)
  const user = userIdOf(context)
  // 宿主切面已经挡过未登录，走到这里的 `null` 是装配缺陷；按 401 回信封，
  // 不放行也不抛 500。
  if (tenant === null || user === null) throw platformError('authentication')
  return { tenantId: String(tenant), userId: String(user) }
}

/**
 * 路径段号：`/memory/ssh/hosts/{id}` 比其它资源多一层 `hosts`，
 * 前三条路由的 `{id}` 在段 3，SSH 主机在段 4。写成命名常量避免再一次数错。
 */
const RESOURCE_SEGMENT = 3
const SSH_HOST_SEGMENT = 4

/** 请求路径某一段（0 起，含 routeKey）；解不开保留原文，交给业务校验。 */
function segmentOf(request: Request, index: number): string {
  const segment = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function paramsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

function textParam(params: URLSearchParams, name: string): string | undefined {
  const value = params.get(name)
  return value === null || value === '' ? undefined : value
}

function intParam(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name)
  if (raw === null || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) ? Math.trunc(value) : fallback
}

function boolParam(params: URLSearchParams, name: string): boolean {
  const value = params.get(name)
  return value === 'true' || value === '1'
}

/**
 * 请求体 → 业务形状。
 *
 * ## 为什么要做「形状归一化」而不是直接 `as T`（本轮修掉的缺陷）
 *
 * 旧插件用 `Json<SpaceDraft>` 之类的 serde 结构体接收请求：字段缺失 / 类型不对时
 * axum **在进业务前**就回 422，永远不会走到 `title.trim()`。TS 侧原先只有一句
 * `as unknown as T`，于是 `{}` 落到 store 里就是 `undefined.trim()` —— 抛出的
 * `TypeError` 又被 `inStore` 归成「存储故障」，对外表现为 **503 存储暂不可用**。
 * 实测（dev 库）：
 *
 * ```bash
 * curl -X POST /admin-api/memory/spaces -d '{}'          # 修前 503；修后 400 空间名称须为 1 至 80 个字符
 * curl -X PUT  /admin-api/memory/sources/<id> -d '{}'    # 修前 503；修后 400 正文不能为空且不能超过 100 KB
 * ```
 *
 * 归一化的判据只有一条：**把字段折叠成 store 校验函数能接住的形状**，不在这里
 * 重复业务文案。例如 `title` 缺失给 `''`，`version` 缺失给 `0`（`!(version >= 1)`
 * 会命中「正文不能为空且不能超过 100 KB」），`role` 缺失给 `''`（`parseRole` 拒绝）。
 * 逐字段的规则必须与 `shared/models.ts` 的接口一致，改形状时两边一起改。
 */
type JsonObject = Record<string, unknown>

/** 字符串字段：缺失 / 类型不符都归一成 `''`，交给 store 的校验函数报出原文案。 */
function textField(body: JsonObject, key: string): string {
  const value = body[key]
  return typeof value === 'string' ? value : ''
}

/** 数字字段：缺失 / 类型不符归一成 `0`（`!(version >= 1)` 这类判据会命中）。 */
function numberField(body: JsonObject, key: string): number {
  const value = body[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function boolField(body: JsonObject, key: string): boolean {
  return body[key] === true
}

function listField(body: JsonObject, key: string): unknown[] {
  const value = body[key]
  return Array.isArray(value) ? value : []
}

/** 把任意 JSON 对象折叠成某个请求体的**最小合法形状**（类型断言前的守门）。 */
const BODY_NORMALIZERS = {
  space: (body: JsonObject): SpaceDraft => ({
    title: textField(body, 'title'),
    ...(typeof body.modelBinding === 'string' ? { modelBinding: body.modelBinding } : {}),
  }),
  member: (body: JsonObject): MemberDraft => ({
    userId: textField(body, 'userId'),
    role: (typeof body.role === 'string' ? body.role : '') as MemberDraft['role'],
  }),
  sourceUpdate: (body: JsonObject): SourceUpdate => ({
    text: textField(body, 'text'),
    version: numberField(body, 'version'),
  }),
  capture: (body: JsonObject): CaptureRequest => {
    const origin: SourceOrigin | undefined = typeof body.origin === 'string' &&
      (SOURCE_ORIGINS as readonly string[]).includes(body.origin)
      ? (body.origin as SourceOrigin)
      : undefined
    return {
      requestId: textField(body, 'requestId'),
      text: textField(body, 'text'),
      ...(typeof body.spaceId === 'string' ? { spaceId: body.spaceId } : {}),
      ...(origin === undefined ? {} : { origin }),
    ...(typeof body.reference === 'string' ? { reference: body.reference } : {}),
    ...(typeof body.clarifies === 'string' ? { clarifies: body.clarifies } : {}),
      ...(Array.isArray(body.images) ? { images: body.images as AttachmentDraft[] } : {}),
      ...(body.deduplicate === true ? { deduplicate: true } : {}),
    }
  },
  import: (body: JsonObject): ImportRequest => ({
    requestId: textField(body, 'requestId'),
    title: textField(body, 'title'),
    text: textField(body, 'text'),
    ...(typeof body.url === 'string' ? { url: body.url } : {}),
  }),
  /**
   * 非法类型（字符串、小数等）原样送进 store：`share.ts` 的区间校验会回
   * 「分享有效期必须在 5 分钟到 365 天之间」。**不能静默丢成默认值** ——
   * 那会把「参数写错」变成「成功创建了一条 30 天分享」。
   */
  share: (body: JsonObject): ShareRequest => (
    body.expiresInSeconds === undefined ? {} : { expiresInSeconds: body.expiresInSeconds as number }
  ),
  review: (body: JsonObject): ReviewRequest => ({
    accept: boolField(body, 'accept'),
    ...(body.versions !== null && typeof body.versions === 'object' && !Array.isArray(body.versions)
      ? { versions: body.versions as Record<string, number> }
      : {}),
  }),
  taskRequest: (body: JsonObject): { spaceId: string } => ({
    spaceId: textField(body, 'spaceId'),
  }),
  /**
   * `result` 是 `CompilationResult`（`entries` 必填）。空体时给**合法的最小形状**，
   * 让 `owned(...)` 先回「租约无效」，而不是在 `applyResult` 解构 `entries` 时崩溃。
   * 字段名必须与 `shared/models.ts` 一致（曾经误写成 `{nodes,edges}`）。
   */
  taskSubmission: (body: JsonObject): TaskSubmission => ({
    lease: textField(body, 'lease'),
    result: (body.result !== null && typeof body.result === 'object' && !Array.isArray(body.result)
      ? body.result
      : { entries: [] }) as TaskSubmission['result'],
  }),
  taskFailure: (body: JsonObject): TaskFailure => ({
    lease: textField(body, 'lease'),
    ...(typeof body.code === 'string' ? { code: body.code } : {}),
  }),
  secretGrant: (body: JsonObject): SecretGrant => ({
    userId: textField(body, 'userId'),
    ...(typeof body.reveal === 'boolean' ? { reveal: body.reveal } : {}),
    ...(typeof body.manage === 'boolean' ? { manage: body.manage } : {}),
  }),
  sshHost: (body: JsonObject): SshHostDraft => ({
    alias: textField(body, 'alias'),
    hostname: textField(body, 'hostname'),
    user: textField(body, 'user'),
    deviceId: textField(body, 'deviceId'),
    ...(typeof body.port === 'number' ? { port: body.port } : {}),
    ...(typeof body.identityFile === 'string' ? { identityFile: body.identityFile } : {}),
    ...(typeof body.proxyJump === 'string' ? { proxyJump: body.proxyJump } : {}),
    ...(typeof body.proxyCommand === 'string' ? { proxyCommand: body.proxyCommand } : {}),
    ...(typeof body.version === 'number' ? { version: body.version } : {}),
  }),
  sshImport: (body: JsonObject): SshImportDraft => ({
    deviceId: textField(body, 'deviceId'),
  }),
  search: (body: JsonObject): SearchRequest => {
    const kind: NodeKind | undefined = typeof body.kind === 'string' &&
      (NODE_KINDS as readonly string[]).includes(body.kind)
      ? (body.kind as NodeKind)
      : undefined
    return {
      ...(typeof body.query === 'string' ? { query: body.query } : {}),
      ...(kind === undefined ? {} : { kind }),
      ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
    }
  },
  recall: (body: JsonObject): RecallRequest => ({
    query: textField(body, 'query'),
    ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
    ...(Array.isArray(body.excludeIds) ? { excludeIds: body.excludeIds.map(String) } : {}),
  }),
  routeRequest: (body: JsonObject): RouteRequest => ({
    sourceId: textField(body, 'sourceId'),
  }),
  activation: (body: JsonObject): ActivationRequest => ({
    ...(Array.isArray(body.nodeIds) ? { nodeIds: body.nodeIds.map(String) } : {}),
  }),
  visibility: (body: JsonObject): VisibilityRequest => ({
    nodeIds: listField(body, 'nodeIds').map(String),
  }),
  rollback: (body: JsonObject): RollbackRequest => ({
    version: numberField(body, 'version'),
    currentVersion: numberField(body, 'currentVersion'),
  }),
  edge: (body: JsonObject): { source: string; target: string; relation: string; evidence?: string } => ({
    source: textField(body, 'source'),
    target: textField(body, 'target'),
    relation: textField(body, 'relation'),
    ...(typeof body.evidence === 'string' ? { evidence: body.evidence } : {}),
  }),
  context: (body: JsonObject): { nodeIds: string[]; depth?: number; maxCharacters?: number } => ({
    nodeIds: listField(body, 'nodeIds').map(String),
    ...(typeof body.depth === 'number' ? { depth: body.depth } : {}),
    ...(typeof body.maxCharacters === 'number' ? { maxCharacters: body.maxCharacters } : {}),
  }),
} as const

type BodyKind = keyof typeof BODY_NORMALIZERS

function jsonBodyOf<K extends BodyKind>(rawBody: unknown, request: Request, kind: K): ReturnType<(typeof BODY_NORMALIZERS)[K]> {
  const text = typeof rawBody === 'string' ? rawBody : ''
  const contentType = request.headers.get('content-type')
  const body = receiveJsonBody(text, contentType)
  return BODY_NORMALIZERS[kind](body) as ReturnType<(typeof BODY_NORMALIZERS)[K]>
}

/** 不加业务字段归一化的原始对象（只给 `nodeDraftOf` 这类自己逐字段判形状的入口用）。 */
function rawJsonBody(rawBody: unknown, request: Request): JsonObject {
  const text = typeof rawBody === 'string' ? rawBody : ''
  return receiveJsonBody(text, request.headers.get('content-type'))
}

/** `receiveJsonBody` 的空体宽容版：旧插件对 `POST /retry` 这类无体端点不看 Content-Type。 */
function bodyOrEmpty<K extends BodyKind>(rawBody: unknown, request: Request, kind: K): ReturnType<(typeof BODY_NORMALIZERS)[K]> {
  const text = typeof rawBody === 'string' ? rawBody : ''
  if (text.trim() === '') return BODY_NORMALIZERS[kind]({}) as ReturnType<(typeof BODY_NORMALIZERS)[K]>
  return jsonBodyOf(text, request, kind)
}

/** `NodeDraft` 的形状（`kind` 的字符串由 store 校验，这里只做类型转换）。 */
function nodeDraftOf(body: JsonObject): NodeDraft {
  const draft: NodeDraft = {
    title: typeof body.title === 'string' ? body.title : '',
    ...(typeof body.kind === 'string' ? { kind: body.kind as NodeKind } : {}),
    ...(typeof body.content === 'string' ? { content: body.content } : {}),
    ...(typeof body.url === 'string' ? { url: body.url } : {}),
    ...(Array.isArray(body.tags) ? { tags: body.tags.map(String) } : {}),
    ...(Array.isArray(body.aliases) ? { aliases: body.aliases.map(String) } : {}),
    ...(typeof body.version === 'number' ? { version: body.version } : {}),
  }
  return draft
}

@Single(ApiController)
export class MemoryController extends ApiController {
  readonly routeKey = MEMORY_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(MemoryService) private readonly service: MemoryService,
    @inject(MemoryCore) private readonly core: MemoryCore,
  ) {
    super()
    this.routeApp = this.defineRoutes()
  }

  /**
   * 分享页是**匿名**入口，且返回 HTML 而不是信封。
   *
   * 三态由 `renderSharedPage` 决定：不存在 / 已过期 / 正常；对外**恒为 200**，
   * 由正文区分（旧插件对「过期」也只在页面上说明，不区分「从未存在」与「曾存在」）。
   * 不给 404 的第二条理由是路由层：`rawResponse` 端点里的 404 被平台当成
   * 「路径没匹配到」，会把页面换成宿主的 JSON 404 信封（见下面那行注释）。
   *
   * CSP 固定 `default-src 'none'`，图片只允许 `data:`（服务端自己拼的加密附件），
   * 脚本一律不允许。
   */
  private async sharedPage(token: string): Promise<Response> {
    const page = await this.core.read((core, session) => renderSharedPage(core, session, token))
    const headers: Record<string, string> = {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "sandbox allow-top-navigation-by-user-activation; default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'",
    }
    // 状态码一律 200：这是**路由层的硬约束**，不是偷懒。`rawResponse` 端点里
    // 404 只表示「这条路径没匹配到」（见 `platform-http` 的 `route-app.ts`），
    // 处理器返回的 404 会被当成未命中转成 `NOT_HANDLED`，最终落到宿主的
    // 404 JSON 信封 —— 旧插件「链接不存在 → 404 页面」的语义整个丢掉。
    // 匿名页靠**正文**区分「失效」与「暂时打不开」，与旧插件对过期也回 200 一致。
    return new Response(page.html, { status: 200, headers })
  }

  private installCaptureRoutes(app: AnyElysia): AnyElysia {
    return app
      .post('/capture', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        // 请求体形状原样交给服务层校验（`validateCapture` 的文案就是旧插件的文案），
        // 这里只做一次类型标注 —— 逐字段手抄一遍会让「可选键缺省」变成「显式 undefined」。
        const body = jsonBodyOf(rawBody, request, 'capture')
        return this.service.capture(actor, body)
      }), { detail: doc('收件：净化、加密、隔离秘密字段并排队整理') })
      .post('/import', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.importSource(actor, jsonBodyOf(rawBody, request, 'import'))
      }), { detail: doc('导入文件/文本：与收件同一隔离管线') })
      .get('/sources', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        const params = paramsOf(request)
        const spaceId = textParam(params, 'spaceId')
        const search = textParam(params, 'query')
        const status = textParam(params, 'status')
        return this.service.listSources(actor, {
          ...(spaceId === undefined ? {} : { spaceId }),
          ...(search === undefined ? {} : { query: search }),
          ...(status === undefined ? {} : { status }),
          distinct: boolParam(params, 'distinct'),
          offset: intParam(params, 'offset', 0),
          limit: intParam(params, 'limit', 200),
        })
      }), { detail: doc('来源列表：净化标题/正文搜索，去重后分页') })
      .get('/sources/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.getSource(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('来源详情：净化正文、状态、秘密摘要与可操作权限') })
      .put('/sources/:id', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'sourceUpdate')
        return this.service.updateSource(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('修订来源正文：重新隔离、加密并排队整理') })
      .delete('/sources/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.deleteSource(actor, segmentOf(request, RESOURCE_SEGMENT))
        return {}
      }), { detail: doc('删除来源：清空原文、凭据与旧任务租约') })
      .post('/sources/:id/original', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.readOriginal(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('读取原文（仅交互式提交者）') })
      .get('/sources/:id/attachments/:attachmentId', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.readAttachment(actor, segmentOf(request, RESOURCE_SEGMENT), segmentOf(request, 5))
      }), { detail: doc('读取来源图片（解密后转 data URL）') })
      .get('/sources/:id/share', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        // 旧协议直接回 `ShareLink | null`，不是 `{share: …}`：多包一层会让前端
        // 拿到 `undefined`，而它按「没有链接」处理 —— 表现是分享按钮永远显示未生成。
        return this.service.getShare(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('查询当前匿名分享链接（无有效链接时为 null）') })
      .post('/sources/:id/share', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = bodyOrEmpty(rawBody, request, 'share')
        return this.service.createShare(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('生成/替换匿名分享链接（旧令牌立即失效）') })
      .delete('/sources/:id/share', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.revokeShare(actor, segmentOf(request, RESOURCE_SEGMENT))
        return {}
      }), { detail: doc('停止匿名分享') })
      .post('/sources/:id/retry', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.retrySource(actor, segmentOf(request, RESOURCE_SEGMENT))
        return {}
      }), { detail: doc('失败/待整理/冲突任务重新排队') })
      .get('/sources/:id/proposal', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.proposeSource(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('读取待核实模型修订') })
      .post('/sources/:id/resolve', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'review')
        return this.service.resolveSource(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('审核待核实修订（接受必须携带版本）') })
  }

  private installTaskRoutes(app: AnyElysia): AnyElysia {
    return app
      .post('/tasks/claim', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'taskRequest')
        return this.service.claimTask(actor, { spaceId: String(body.spaceId ?? '') })
      }), { detail: doc('工作进程领取整理任务（需 memory:compile）') })
      .post('/tasks/:id/submit', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'taskSubmission')
        return this.service.submitTask(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('提交整理结果（原子写入图谱）') })
      .post('/tasks/:id/fail', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'taskFailure')
        return this.service.failTask(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('回报整理失败（cancelled 不计失败次数）') })
      .get('/tasks/:id/proposal', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.proposeSource(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('读取任务对应的待核实结果') })
  }

  private installSpaceRoutes(app: AnyElysia): AnyElysia {
    return app
      .get('/spaces', ({ context }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.listSpaces(actor)
      }), { detail: doc('空间列表（首次访问惰性创建个人空间）') })
      .post('/spaces', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.createSpace(actor, jsonBodyOf(rawBody, request, 'space'))
      }), { detail: doc('新建团队空间') })
      .put('/spaces/:id', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.updateSpace(
          actor,
          segmentOf(request, RESOURCE_SEGMENT),
          jsonBodyOf(rawBody, request, 'space'),
        )
      }), { detail: doc('修改空间名称与模型绑定') })
      .get('/spaces/:id/members', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.listMembers(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('空间成员列表') })
      .post('/spaces/:id/members', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.upsertMember(
          actor,
          segmentOf(request, RESOURCE_SEGMENT),
          jsonBodyOf(rawBody, request, 'member'),
        )
        return {}
      }), { detail: doc('新增或修改空间成员角色') })
      .delete('/spaces/:id/members/:user', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.removeMember(actor, segmentOf(request, RESOURCE_SEGMENT), segmentOf(request, 5))
        return {}
      }), { detail: doc('移除成员并撤销该空间秘密授权') })
  }

  private installSecretRoutes(app: AnyElysia): AnyElysia {
    return app
      .get('/secrets', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.listSecrets(actor, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('秘密字段摘要（不含明文）') })
      .post('/secrets/:id/reveal', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.revealSecret(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('揭示秘密明文（独立授权，禁止缓存）') })
      .put('/secrets/:id/grants', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.grantSecret(
          actor,
          segmentOf(request, RESOURCE_SEGMENT),
          jsonBodyOf(rawBody, request, 'secretGrant'),
        )
        return {}
      }), { detail: doc('修改秘密授权（目标必须是空间成员）') })
  }

  private installSshRoutes(app: AnyElysia): AnyElysia {
    return app
      .get('/ssh/hosts', ({ context }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.listSshHosts(actor)
      }), { detail: doc('SSH 主机元数据列表') })
      .post('/ssh/hosts', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.createSshHost(actor, jsonBodyOf(rawBody, request, 'sshHost'))
      }), { detail: doc('新建 SSH 主机元数据（初始 draft）') })
      .put('/ssh/hosts/:id', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.updateSshHost(
          actor,
          segmentOf(request, SSH_HOST_SEGMENT),
          jsonBodyOf(rawBody, request, 'sshHost'),
        )
      }), { detail: doc('修改 SSH 主机元数据（连接字段变化回到 draft）') })
      .delete('/ssh/hosts/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.deleteSshHost(actor, segmentOf(request, SSH_HOST_SEGMENT))
        return {}
      }), { detail: doc('删除 SSH 主机元数据（不触碰设备）') })
      .get('/ssh/devices', ({ context }) => guard(async () => {
        actorOf(context)
        return this.service.listSshDevices()
      }), { detail: doc('配对设备列表（本仓未接入设备通道）') })
      .post('/ssh/hosts/:id/apply', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.applySshHost(actor, segmentOf(request, SSH_HOST_SEGMENT))
      }), { detail: doc('写入配对设备（本仓未接入设备通道）') })
      .post('/ssh/hosts/:id/verify', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.verifySshHost(actor, segmentOf(request, SSH_HOST_SEGMENT))
      }), { detail: doc('验证免密登录（本仓未接入设备通道）') })
      .post('/ssh/import', ({ context, rawBody, request }) => guard(async () => {
        actorOf(context)
        return this.service.importSshHosts(
          jsonBodyOf(rawBody, request, 'sshImport'),
        )
      }), { detail: doc('从配对设备导入已有 SSH 配置（本仓未接入设备通道）') })
  }

  private installGraphRoutes(app: AnyElysia): AnyElysia {
    return app
      .get('/graph', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.graph(actor, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('图谱概览：至多 200 个知识节点与 800 条关系') })
      .post('/search', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'search')
        return this.service.search(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('搜索节点：标题、正文、标签、别名') })
      .post('/recall', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'recall')
        return this.service.recall(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('关键词 + 图谱召回候选（至多 24 项）') })
      .post('/route', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'routeRequest')
        return this.service.route(actor, String(body.sourceId ?? ''), textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('对话意图路由（当前空间已净化来源）') })
      .post('/activation', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = bodyOrEmpty(rawBody, request, 'activation')
        return this.service.activation(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('激活节点：种子 + 一层邻域，至多 120 节点') })
      .post('/visibility', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'visibility')
        return this.service.visibility(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('批量过滤仍可见的节点 ID（至多 400）') })
      .get('/nodes/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.getNode(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('读取节点完整正文') })
      .post('/nodes', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = rawJsonBody(rawBody, request)
        return this.service.createNode(actor, nodeDraftOf(body), textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('新建人工节点') })
      .put('/nodes/:id', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = rawJsonBody(rawBody, request)
        return this.service.updateNode(actor, segmentOf(request, RESOURCE_SEGMENT), nodeDraftOf(body))
      }), { detail: doc('修改节点（必须携带当前 version）') })
      .delete('/nodes/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.deleteNode(actor, segmentOf(request, RESOURCE_SEGMENT))
        return {}
      }), { detail: doc('删除节点或来源') })
      .get('/nodes/:id/edges', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.nodeEdges(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('节点关系（一层，含跨节点）') })
      .get('/nodes/:id/sources', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.nodeSources(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('节点的来源依据') })
      .get('/nodes/:id/revisions', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        return this.service.revisions(actor, segmentOf(request, RESOURCE_SEGMENT))
      }), { detail: doc('版本历史（最近 100 条）') })
      .post('/nodes/:id/rollback', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'rollback')
        return this.service.rollback(actor, segmentOf(request, RESOURCE_SEGMENT), body)
      }), { detail: doc('回滚到旧版本（生成新的人工修订）') })
      .post('/edges', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'edge')
        return this.service.createEdge(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('新建或更新关系') })
      .delete('/edges/:id', ({ context, request }) => guard(async () => {
        const actor = actorOf(context)
        await this.service.deleteEdge(actor, segmentOf(request, RESOURCE_SEGMENT))
        return {}
      }), { detail: doc('删除关系') })
      .post('/context', ({ context, rawBody, request }) => guard(async () => {
        const actor = actorOf(context)
        const body = jsonBodyOf(rawBody, request, 'context')
        return this.service.context(actor, body, textParam(paramsOf(request), 'spaceId'))
      }), { detail: doc('拼装上下文 Markdown（深度 1~3，上限 100000 字符）') })
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(this.routeKey, (app) => {
      const withCapture = this.installCaptureRoutes(app)
      const withTasks = this.installTaskRoutes(withCapture)
      const withSpaces = this.installSpaceRoutes(withTasks)
      const withSecrets = this.installSecretRoutes(withSpaces)
      const withSsh = this.installSshRoutes(withSecrets)
      return this.installGraphRoutes(withSsh)
        .get('/share/:token', async ({ request }) => rawRouteResponse(await this.sharedPage(segmentOf(request, RESOURCE_SEGMENT))), {
          detail: { ...doc('匿名分享页（HTML，无登录）'), anonymous: true, rawResponse: true },
        })
    })
  }
}
