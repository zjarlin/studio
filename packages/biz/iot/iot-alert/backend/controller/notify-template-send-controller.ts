/**
 * 三类模板列表页「测试」按钮的端点：`POST /iot/notify-template/test-send`。
 *
 * 旧芋道分别挂在 `send-mail` / `send-sms` / `notify-template/send` 三个端点上，
 * 而且只写假成功日志。这里合成一个端点，统一走 `NotifyTemplateSendService` →
 * 真投递发送器，前端因此只要按 `option.testSend` 声明渠道即可，不必知道三类模板
 * 各自的表与端点。
 *
 * 鉴权沿用旧协议：先 `requireLegacyPrincipal(context)`，匿名打这个端点回 401。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { platformError, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { ApiController, createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { requireLegacyPrincipal } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { textOf as textOfOf } from '@zjarlin/scalar-kit/shared'
import {
  NotifyTemplateSendService,
  type TemplateSendChannel,
  type TemplateSendInput,
} from '../service/notify-template-send-service.ts'

const ROUTE_KEY = '/iot/notify-template'
const NOTIFY_TAG = '告警通知模板'

const DOCS = {
  testSend: { summary: '测试模板发送链路（真实投递）', tags: [NOTIFY_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class NotifyTemplateSendController extends ApiController {
  readonly routeKey = ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(NotifyTemplateSendService) private readonly service: NotifyTemplateSendService,
  ) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(this.routeKey, (app) => { defineRuntimeRoutes(app)
        .post('/test-send', async ({ context, rawBody, request }) => {
          requireLegacyPrincipal(context)
          const body = json<Record<string, unknown>>(rawBody, request.headers.get('content-type'))
          const channel = Number(body['channel'])
          if (channel !== 1 && channel !== 2 && channel !== 3) {
            throw platformError('validation', '通知渠道只能是 1（短信）/ 2（邮件）/ 3（站内信）')
          }
          const input: TemplateSendInput = {
            channel: channel as TemplateSendChannel,
            code: textOf(body['code']),
            recipient: textOf(body['recipient']),
            params: paramsOf(body['params']),
          }
          return await this.service.sendTest(input, tenantOf(context))
        }, DOCS.testSend)
    return app },
    )
  }
}

function json<T>(rawBody: unknown, contentType: string | null): T {
  return receiveJsonBody(typeof rawBody === 'string' ? rawBody : '', contentType) as T
}

/** 非空文本：`null` / `undefined` → `''`（口径见 `@zjarlin/scalar-kit` 的 `textOf`）。 */
const textOf = textOfOf

/** 模板参数只收「字符串 → 字符串」对象；数组 / 标量一律当空，避免把奇怪的 body 带进渲染。 */
function paramsOf(value: unknown): Record<string, string> {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return {}
  const params: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    params[key] = textOf(item)
  }
  return params
}

/**
 * 本次调用实际访问的租户号。`HttpContext` 上**没有** `tenantId` 字段 —— 只有
 * `principal.tenantId` 与 `visitTenantId`，两者由 `buildHttpContext()` 从
 * `tenant-id` / `visit-tenant-id` 请求头解析并做越权校验后写入。此前这里读
 * `context.tenantId` 恒得 undefined，于是站内信写进 `system_user_message` 的
 * `tenant_id` 是 NULL，而「站内信记录」按 `tenantColumn: tenant_id` 过滤，用户
 * 看到「提示成功、记录里没有」。统一用 `visitTenantIdOf()`（全仓唯一口径）。
 */
function tenantOf(context: HttpContext): string | null {
  const tenant = visitTenantIdOf(context)
  return tenant === null || tenant === undefined ? null : String(tenant)
}
