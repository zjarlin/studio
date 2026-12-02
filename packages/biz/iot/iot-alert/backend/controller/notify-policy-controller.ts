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
        })
        .post('/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.savePolicy(json<NotifyPolicy>(rawBody, request.headers.get('content-type')))
        })
        .delete('/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deletePolicy(idOf(request, 'id'))
        })
        .post('/resolve', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.resolveService.resolve(json(rawBody, request.headers.get('content-type')))
        })
        // `/dispatch`：按事件解析策略并真实投递（含回执落库），与 JVM Dispatcher 同序。
        .post('/dispatch', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = json<NotifyEvent | ResolveResult>(rawBody, request.headers.get('content-type'))
          if ('plans' in body) {
            return this.dispatcher.dispatchPlans(body.plans, null)
          }
          return this.dispatcher.dispatch(body)
        })
        // `/retry`：重试 PENDING 回执，最多 5 次后标 FAILED。
        .post('/retry', ({ context, request }) => {
          requireLegacyPrincipal(context)
          const limitParam = new URL(request.url).searchParams.get('limit')
          const limit = limitParam === null ? 100 : Number(limitParam)
          return this.dispatcher.retryPending(Number.isFinite(limit) ? limit : 100)
        })
        .get('/silences', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.store.listSilences()
        })
        .post('/silence', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.createSilence(json<SilenceInput>(rawBody, request.headers.get('content-type')))
        })
        .put('/silence', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const input = json<SilenceInput>(rawBody, request.headers.get('content-type'))
          return this.store.updateSilence(idOf(request, 'id'), input)
        })
        .delete('/silence', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.revokeSilence(idOf(request, 'id'))
        })
        .get('/group/list', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.store.listGroups()
        })
        .post('/group/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.saveGroup(json<NotifyGroup>(rawBody, request.headers.get('content-type')))
        })
        .delete('/group/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deleteGroup(idOf(request, 'id'))
        })
        .get('/group/members', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.listMembers(idOf(request, 'groupId'))
        })
        .post('/group/member/save', ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          return this.store.saveMember(json<NotifyGroupMember>(rawBody, request.headers.get('content-type')))
        })
        .delete('/group/member/delete', ({ context, request }) => {
          requireLegacyPrincipal(context)
          return this.store.deleteMember(idOf(request, 'id'))
        }),
    )
  }
}

function json<T>(rawBody: unknown, contentType: string | null): T {
  return receiveJsonBody(typeof rawBody === 'string' ? rawBody : '', contentType) as T
}

function idOf(request: Request, name: string): string {
  return legacyIdentifier(legacySingleParameter(new URL(request.url).searchParams, name), name)
}
