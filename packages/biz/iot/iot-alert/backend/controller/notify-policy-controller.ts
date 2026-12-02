/**
 * `/iot/notify-policy` 的旧协议路由（通知策略 + 通知组 + 静默 + resolve）。
 *
 * JVM 基线 `site.addzero.biz.iot.alarm.notify.NotifyPolicyController`：
 * routeKey `/iot/notify-policy`，端点 list / save / delete / resolve / silences /
 * silence(POST|PUT|DELETE) 与 group/** 、group/member/**；class 常量池另有
 * `/dispatch` 与 `/retry`（投递闭环，2026-11-30 补全：实现派发与重试）。
 *
 * ## 为什么 group 与 member 挂在同一类
 *
 * `ApiController.routeKey` 是单个字符串，`routeAppsOf` 会拒绝同一 routeKey 被
 * 两个 Controller 认领。因此 14 条自有端点全部在一个类里，用相对路径区分。
 *
 * ## 鉴权与参数
 *
 * 每个 handler 先 `requireLegacyPrincipal(context)` 再读请求体 / 参数；匿名打
 * 写端点在 JVM 上是 401，不能先读体泄露端点存在性。id 用 `legacyIdentifier`
 * 保持十进制字符串，19 位雪花号不经 number。
 */
import type { HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import {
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
  ResolveResult,
  SilenceInput,
} from '../../shared/index.ts'
import { NotificationDispatcher } from '../service/notification-dispatcher.ts'
import { NotifyRepository } from '../service/notify-repository.ts'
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
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(NotifyRepository) private readonly store: NotifyRepository,
    @inject(NotifyResolveService) private readonly resolveService: NotifyResolveService,
    @inject(NotificationDispatcher) private readonly dispatcher: NotificationDispatcher,
  ) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/list', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.store.listPolicies()
        }, { detail: DOCS.list })
        .post('/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.savePolicy(json<NotifyPolicy>(rawBody, request.headers.get('content-type')))
        }, { detail: DOCS.save })
        .delete('/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deletePolicy(idOf(request, 'id'))
        }, { detail: DOCS.remove })
        .post('/resolve', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.resolveService.resolve(json(rawBody, request.headers.get('content-type')))
        }, { detail: DOCS.resolve })
        // `/dispatch`：按事件解析策略并真实投递（含回执落库），与 JVM Dispatcher 同序。
        .post('/dispatch', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = json<NotifyEvent | ResolveResult>(rawBody, request.headers.get('content-type'))
          if ('plans' in body) {
            return this.dispatcher.dispatchPlans(body.plans, null)
          }
          return this.dispatcher.dispatch(body)
        }, { detail: DOCS.dispatch })
        // `/retry`：重试 PENDING 回执，最多 5 次后标 FAILED。
        .post('/retry', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const limitParam = new URL(request.url).searchParams.get('limit')
          const limit = limitParam === null ? 100 : Number(limitParam)
          return this.dispatcher.retryPending(Number.isFinite(limit) ? limit : 100)
        }, { detail: DOCS.retry })
        .get('/silences', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.store.listSilences()
        }, { detail: DOCS.silences })
        .post('/silence', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.createSilence(json<SilenceInput>(rawBody, request.headers.get('content-type')))
        }, { detail: DOCS.silenceCreate })
        .put('/silence', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const input = json<SilenceInput>(rawBody, request.headers.get('content-type'))
          return this.store.updateSilence(idOf(request, 'id'), input)
        }, { detail: DOCS.silenceUpdate })
        .delete('/silence', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.revokeSilence(idOf(request, 'id'))
        }, { detail: DOCS.silenceRemove })
        .get('/group/list', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.store.listGroups()
        }, { detail: DOCS.groups })
        .post('/group/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.saveGroup(json<NotifyGroup>(rawBody, request.headers.get('content-type')))
        }, { detail: DOCS.groupSave })
        .delete('/group/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deleteGroup(idOf(request, 'id'))
        }, { detail: DOCS.groupRemove })
        .get('/group/members', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.listMembers(idOf(request, 'groupId'))
        }, { detail: DOCS.members })
        .post('/group/member/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.saveMember(json<NotifyGroupMember>(rawBody, request.headers.get('content-type')))
        }, { detail: DOCS.memberSave })
        .delete('/group/member/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deleteMember(idOf(request, 'id'))
        }, { detail: DOCS.memberRemove }),
    )
  }
}

function json<T>(rawBody: unknown, contentType: string | null): T {
  return receiveJsonBody(typeof rawBody === 'string' ? rawBody : '', contentType) as T
}

function idOf(request: Request, name: string): string {
  return legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, name), name)
}
