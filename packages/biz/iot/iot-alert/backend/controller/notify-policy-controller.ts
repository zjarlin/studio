/**
 * `/iot/notify-policy` 的旧协议路由（通知策略 + 通知组 + 静默 + resolve）。
 *
 * JVM 基线 `site.addzero.biz.iot.alarm.notify.NotifyPolicyController`：
 * routeKey `/iot/notify-policy`，端点 list / save / delete / resolve / silences /
 * silence(POST|PUT|DELETE) 与 group/** 、group/member/**；class 常量池另有
 * `/dispatch` 与 `/retry`（投递闭环，2026-11-30 补全：实现派发与重试）。
 * `/dispatch` 只接收事件，由服务端按访问租户解析投递计划，不接受外部提交 `plans`。
 *
 * ## 为什么 group 与 member 挂在同一类
 *
 * `ApiController.routeKey` 是单个字符串，`routeAppsOf` 会拒绝同一 routeKey 被
 * 两个 Controller 认领。因此 14 条自有端点全部在一个类里，用相对路径区分。
 *
 * ## 鉴权与参数
 *
 * 每个 handler 先 `requireLegacyPrincipal(context)` 再读请求体 / 参数；匿名打
 * 写端点在 JVM 上是 401，不能先读体泄露端点存在性。查询参数 id 用
 * `legacyIdentifier` 保持十进制字符串；请求体里的主键在进入仓储前按旁表原文
 * 归一，19 位雪花号不经 `number`。保存类端点返回显式 JSON 响应，避免 Elysia
 * 把数字形态的字符串再解析成 `number`。
 */
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  ApiController,
  createRoutePlugin,
  receiveJsonBody,
  type AnyElysia,
  defineRuntimeRoutes,
} from '@zjarlin/platform-http/backend'
import {
  jsonResponse,
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyLong,
  legacyIdentifier,
  legacySingleParameter,
  requireLegacyPrincipal,
} from '@zjarlin/system-api/backend'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  NotifyGroup,
  NotifyGroupMember,
  NotifyPolicy,
  SilenceInput,
} from '../../shared/index.ts'
import { NotificationDispatcher } from '../service/notification-dispatcher.ts'
import { NotifyRepository } from '../service/notify-repository.ts'
import { instantMillisOrNull } from '../service/instant.ts'
import { NotifyResolveService, type NotifyEvent } from '../service/notify-resolve-service.ts'

const ROUTE_KEY = '/iot/notify-policy'
const NOTIFY_TAG = '告警通知策略'

/**
 * 每条端点的文档元数据。
 *
 * 缺了它，接口库卡片标题会回落成 `operationId`（`post_iot_notify_policy_save`），
 * 而 `backend-ts/tests/contracts/api-docs.test.ts` 对全仓每条 operation 都断言
 * `summary` 非空、`tags` 非空且不是路径派生值 —— 新增端点漏写会当场指名道姓。
 * 只用一个 tag：这一族是同一条业务链路（策略 → 静默 → 通知组），
 * 拆成三栏只会让同一件事在接口库里分散到三个抽屉。
 */
const DOCS = {
  list: { summary: '查询通知策略列表', tags: [NOTIFY_TAG] },
  save: { summary: '保存通知策略', tags: [NOTIFY_TAG] },
  remove: { summary: '删除通知策略', tags: [NOTIFY_TAG] },
  resolve: { summary: '解析事件命中的通知策略', tags: [NOTIFY_TAG] },
  dispatch: { summary: '按策略派发通知（含回执落库）', tags: [NOTIFY_TAG] },
  retry: { summary: '重试待投递回执', tags: [NOTIFY_TAG] },
  silences: { summary: '查询静默规则', tags: [NOTIFY_TAG] },
  silenceCreate: { summary: '新建静默规则', tags: [NOTIFY_TAG] },
  silenceUpdate: { summary: '修改静默规则', tags: [NOTIFY_TAG] },
  silenceRemove: { summary: '撤销静默规则', tags: [NOTIFY_TAG] },
  groups: { summary: '查询通知组列表', tags: [NOTIFY_TAG] },
  groupSave: { summary: '保存通知组', tags: [NOTIFY_TAG] },
  groupRemove: { summary: '删除通知组', tags: [NOTIFY_TAG] },
  members: { summary: '查询通知组成员', tags: [NOTIFY_TAG] },
  memberSave: { summary: '保存通知组成员', tags: [NOTIFY_TAG] },
  memberRemove: { summary: '删除通知组成员', tags: [NOTIFY_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class NotifyPolicyController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(NotifyRepository) private readonly store: NotifyRepository,
    @inject(NotifyResolveService) private readonly resolveService: NotifyResolveService,
    @inject(NotificationDispatcher) private readonly dispatcher: NotificationDispatcher,
  ) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(this.routeKey, (app) => { defineRuntimeRoutes(app)
        .get('/list', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.store.listPolicies(visitTenantIdOf(context))
          }, DOCS.list)
          .post('/save', async ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = json<Readonly<Record<string, unknown>>>(rawBody, request.headers.get('content-type'))
            const id = await this.store.savePolicy(policyOf(body), visitTenantIdOf(context))
            if (id === null) throw notifyNotFound('通知策略')
            return jsonResponse(id)
          }, DOCS.save)
          .delete('/delete', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.store.deletePolicy(idOf(request, 'id'), visitTenantIdOf(context))
          }, DOCS.remove)
          .post('/resolve', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const event = json<NotifyEvent>(rawBody, request.headers.get('content-type'))
            // 事件归属只能取访问租户。允许请求体覆盖 tenantId 会让任何已登录用户
            // 用别家租户的条件解析策略、收件人与正文，绕过请求头租户切换权限。
            return this.resolveService.resolve({
              ...event,
              tenantId: visitTenantIdOf(context),
            })
          }, DOCS.resolve)
          // `/dispatch`：按事件解析策略并真实投递（含回执落库），与 JVM Dispatcher 同序。
          .post('/dispatch', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = json<NotifyEvent & { readonly plans?: unknown }>(rawBody, request.headers.get('content-type'))
            // 外部只能提交事件，由服务端按访问租户重新解析投递计划。旧实现接受
            // 请求体里的 `plans` 直接发送，等于把任意收件人与正文交给调用方伪造。
            const { plans: _ignoredPlans, tenantId: _ignoredTenant, ...event } = body
            return this.dispatcher.dispatch({
              ...event,
              tenantId: visitTenantIdOf(context),
            })
          }, DOCS.dispatch)
          // `/retry`：重试 PENDING 回执，最多 5 次后标 FAILED。
          .post('/retry', ({ context, request }) => {
            requireLegacyPrincipal(context)
            const limitParam = new URL(request.url).searchParams.get('limit')
            const limit = limitParam === null ? 100 : Number(limitParam)
            return this.dispatcher.retryPending(visitTenantIdOf(context), Number.isFinite(limit) ? limit : 100)
          }, DOCS.retry)
          .get('/silences', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.store.listSilences(visitTenantIdOf(context))
          }, DOCS.silences)
          .post('/silence', async ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            return jsonResponse(await this.store.createSilence(
              silenceOf(json<Readonly<Record<string, unknown>>>(rawBody, request.headers.get('content-type'))),
              visitTenantIdOf(context),
            ))
          }, DOCS.silenceCreate)
          .put('/silence', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const input = silenceOf(json<Readonly<Record<string, unknown>>>(rawBody, request.headers.get('content-type')))
            return this.store.updateSilence(idOf(request, 'id'), input, visitTenantIdOf(context))
          }, DOCS.silenceUpdate)
          .delete('/silence', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.store.revokeSilence(idOf(request, 'id'), visitTenantIdOf(context))
          }, DOCS.silenceRemove)
          .get('/group/list', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.store.listGroups(visitTenantIdOf(context))
          }, DOCS.groups)
          .post('/group/save', async ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = json<Readonly<Record<string, unknown>>>(rawBody, request.headers.get('content-type'))
            const id = await this.store.saveGroup(
              groupOf(body),
              visitTenantIdOf(context),
            )
            if (id === null) throw notifyNotFound('通知组')
            return jsonResponse(id)
          }, DOCS.groupSave)
          .delete('/group/delete', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.store.deleteGroup(idOf(request, 'id'), visitTenantIdOf(context))
          }, DOCS.groupRemove)
          .get('/group/members', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.store.listMembers(idOf(request, 'groupId'), visitTenantIdOf(context))
          }, DOCS.members)
          .post('/group/member/save', async ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = json<Readonly<Record<string, unknown>>>(rawBody, request.headers.get('content-type'))
            const id = await this.store.saveMember({
              ...body,
              id: optionalLong(body, 'id') ?? undefined,
              groupId: requiredPositiveLong(body, 'groupId', '必须指定通知组'),
              memberId: requiredPositiveLong(body, 'memberId', '成员 id 无效'),
              memberType: requiredMemberType(body.memberType),
              channel: optionalChannel(body),
            } as unknown as NotifyGroupMember, visitTenantIdOf(context))
            if (id === null) throw notifyNotFound('通知组')
            return jsonResponse(id)
          }, DOCS.memberSave)
          .delete('/group/member/delete', ({ context, request }) => {
            requireLegacyPrincipal(context)
            return this.store.deleteMember(idOf(request, 'id'), visitTenantIdOf(context))
          }, DOCS.memberRemove)
    return app },
    )
  }
}

function json<T>(rawBody: unknown, contentType: string | null): T {
  return receiveJsonBody(typeof rawBody === 'string' ? rawBody : '', contentType) as T
}

/**
 * 策略保存请求体：两个主键在交给仓储前归一成十进制字符串。
 *
 * `receiveJsonBody()` 的解析结果形状不变，19 位整数的原文只记在旁表里；
 * 直接把它当 `NotifyPolicy` 用会让仓储读到舍过的 `number`。渠道行按整组
 * 替换保存，提交的渠道行 `id` 不参与读写。
 */
function policyOf(body: Readonly<Record<string, unknown>>): NotifyPolicy {
  const policy = normalizeLongFields(body, ['id', 'escalationPolicyId']) as unknown as NotifyPolicy
  // 冻结基线 NotifyPolicyController 的保存前校验必须与服务端一起落地：只靠页面
  // 校验会让直连 API 写入空名称、无渠道或未知渠道的策略，随后解析链路拿到
  // 一条永远投递不出去的配置。
  const name = typeof policy.name === 'string' ? policy.name : ''
  // 冻结基线只对 `isBlank()` 判空，落库保留请求原文（含首尾空白）。
  if (name.trim().length === 0) throw platformError('validation', '策略名称不能为空')
  const channels = Array.isArray(policy.channels) ? policy.channels : []
  if (channels.length === 0) throw platformError('validation', '至少配置一个级别渠道')
  for (const channel of channels) {
    if (!NOTIFY_CHANNEL_VALUES.has(Number(channel.channel))) {
      throw platformError('validation', `未知通知渠道：${String(channel.channel)}`)
    }
  }
  return { ...policy, name, channels }
}

/** 通知组保存体：名称与状态在进仓储前校验，避免数据库约束错误泄露成 500。 */
function groupOf(body: Readonly<Record<string, unknown>>): NotifyGroup {
  const group = normalizeLongFields(body, ['id']) as unknown as NotifyGroup
  // 与策略同一口径：只对判空副本 trim，落库保留原文。
  const name = typeof group.name === 'string' ? group.name : ''
  if (name.trim().length === 0) throw platformError('validation', '通知组名称不能为空')
  if (group.status !== 0 && group.status !== 1) throw platformError('validation', '通知组状态无效')
  return { ...group, name }
}

/** 静默窗口：时间必须可解析且结束晚于开始，原因不能为空（与冻结基线同文案）。 */
function silenceOf(body: Readonly<Record<string, unknown>>): SilenceInput {
  const startsAt = typeof body.startsAt === 'string' ? body.startsAt : ''
  const endsAt = typeof body.endsAt === 'string' ? body.endsAt : ''
  const start = instantOf(startsAt)
  if (start === null) throw platformError('validation', `静默开始时间格式无效：${startsAt}`)
  const end = instantOf(endsAt)
  if (end === null) throw platformError('validation', `静默结束时间格式无效：${endsAt}`)
  if (end <= start) throw platformError('validation', '静默结束时间必须晚于开始时间')
  const reason = typeof body.reason === 'string' ? body.reason : ''
  // 冻结基线只对 `isNotBlank()` 判空；落库写 `reason.take(1000)`，原文不 trim。
  if (reason.trim().length === 0) throw platformError('validation', '静默必须填写原因')
  return {
    matcher: (body.matcher as Record<string, unknown> | undefined) ?? {},
    startsAt,
    endsAt,
    reason: reason.slice(0, 1000),
  }
}

/**
 * 冻结基线用 `Instant.parse()`（ISO_INSTANT）。
 *
 * 判据抽在 `backend/service/instant.ts`，与告警报表的 from/to 共用同一份：
 * `Date.parse()` 会接受仅日期的 `2026-12-06`、无时区时刻与 24 时以外的越界值，
 * JVM 都不接受。两处各写一套迟早漂移。
 */
function instantOf(value: string): number | null {
  return instantMillisOrNull(value)
}

/**
 * 把指定的 `Long` 槽位归一成十进制字符串；缺键保持缺键，显式 `null` 保持 `null`。
 *
 * `legacyBodyLong()` 同时负责负数、正号、空白与 64 位范围判据，和旧协议的
 * Jackson 反序列化口径一致。
 */
function normalizeLongFields(
  body: Readonly<Record<string, unknown>>,
  fields: readonly string[],
): Record<string, unknown> {
  const normalized: Record<string, unknown> = { ...body }
  for (const field of fields) {
    const value = legacyBodyLong(body, field)
    if (value !== undefined) {
      normalized[field] = value
    }
  }
  return normalized
}

/** 可选 `Long` 主键：缺键与显式 `null` 都读作「没有」。 */
function optionalLong(body: Readonly<Record<string, unknown>>, field: string): string | null | undefined {
  return legacyBodyLong(body, field)
}

/** 必填 `Long` 主键：缺键与显式 `null` 都是请求体形状错误。 */
function requiredLong(body: Readonly<Record<string, unknown>>, field: string): string {
  const value = legacyBodyLong(body, field)
  if (value === undefined || value === null) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value
}

/**
 * 必填正 `Long` 主键：冻结基线先反序列化再判 `<= 0`，两段错误的文案不同。
 *
 * 判据只匹配十进制字符串，全程不经过 `Number()`，19 位雪花号不会丢末位。
 */
function requiredPositiveLong(
  body: Readonly<Record<string, unknown>>,
  field: string,
  message: string,
): string {
  const value = requiredLong(body, field)
  if (!/^[1-9]\d*$/.test(value)) throw platformError('validation', message)
  return value
}

/** 冻结基线 `NotifyChannels.ALL`：短信 / 邮件 / 站内信 / WebSocket。 */
const NOTIFY_CHANNEL_VALUES: ReadonlySet<number> = new Set([1, 2, 3, 4])

/** 成员类型：JSON 里只接受字面量 USER / ROLE。 */
function requiredMemberType(value: unknown): 'USER' | 'ROLE' {
  if (value === 'USER' || value === 'ROLE') return value
  throw platformError('validation', '成员类型只能是 USER 或 ROLE')
}

/** 成员的渠道路由：缺省与 null 都是空，其它值必须是已知渠道。 */
function optionalChannel(body: Readonly<Record<string, unknown>>): number | null {
  const value = body.channel
  if (value === undefined || value === null) return null
  const channel = Number(value)
  if (!Number.isInteger(channel) || !NOTIFY_CHANNEL_VALUES.has(channel)) {
    throw platformError('validation', `未知通知渠道：${String(value)}`)
  }
  return channel
}

function idOf(request: Request, name: string): string {
  return legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, name), name)
}

/**
 * 写路径的目标不可见时统一按「不存在」处理。
 *
 * 不能回 `false`：那与「已删除」无法区分，前端会把一次跨租户越权尝试
 * 显示成成功。也不能回 403：那等于确认这个 id 在别的租户里存在。
 */
function notifyNotFound(resource: string): ReturnType<typeof platformError> {
  return platformError('notFound', `${resource}不存在`)
}
