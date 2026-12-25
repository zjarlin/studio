/**
 * `/agent/*` 旧协议路由。
 *
 * 与 JVM `AgentManagementController` 的六条管理端点一一对应：
 * `settings` / `models` / `definitions/{agentCode}` / `structured-output`。
 * 会话流式端点（`/agent/conversations*`、`/agent/v1/responses`）不在本次范围；
 * 页面助手的 Pi 通道另加 `/agent/pi/chat`（SSE）与 `/agent/pi/tool-result`，
 * 让浏览器经宿主后端运行 Pi 并回传页面白名单工具结果。
 */
import { platformError, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ApiController, createRoutePlugin, receiveJsonBody, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import { requireLegacyPrincipal, type LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  AgentDefinitionCommand,
  AgentPagePromptCommand,
  AgentProviderSettingsCommand,
  AgentStructuredOutputRequest,
} from '../../shared/agent.ts'
import { AgentService } from '../service/agent-service.ts'
import { parsePiChatRequest, PiAgentChatService } from '../service/pi-agent-chat.ts'
import { piChatSseResponse } from '../service/pi-agent-sse.ts'

const AGENT_ROUTE_KEY = '/agent'
const AGENT_TAG = '智能体'

const DOCS = {
  settings: { summary: '读取智能体服务商设置', tags: [AGENT_TAG] },
  updateSettings: { summary: '保存智能体服务商设置', tags: [AGENT_TAG] },
  models: { summary: '读取上游模型目录', tags: [AGENT_TAG] },
  definition: { summary: '读取智能体定义', tags: [AGENT_TAG] },
  updateDefinition: { summary: '保存智能体定义', tags: [AGENT_TAG] },
  structuredOutput: { summary: '结构化输出', tags: [AGENT_TAG] },
  piChat: { summary: '页面助手 Pi 会话（SSE）', tags: [AGENT_TAG] },
  piToolResult: { summary: '页面助手工具结果回传', tags: [AGENT_TAG] },
  pagePrompt: { summary: '读取页面级助手提示词', tags: [AGENT_TAG] },
  savePagePrompt: { summary: '保存页面级助手提示词', tags: [AGENT_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class AgentController extends ApiController {
  readonly routeKey = AGENT_ROUTE_KEY
  readonly routeApp: AnyElysia

  constructor(
    @inject(AgentService) private readonly service: AgentService,
    @inject(PiAgentChatService) private readonly piChat: PiAgentChatService,
  ) {
    super()
    this.routeApp = createRoutePlugin<HttpContext>(this.routeKey, (app) => { defineRuntimeRoutes(app)
        .get('/settings', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.service.settings()
          }, DOCS.settings)
          .put('/settings', ({ context, rawBody, request }) => {
            const principal = requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const command: AgentProviderSettingsCommand = {
              baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : '',
              ...(typeof body.apiKey === 'string' ? { apiKey: body.apiKey } : {}),
            }
            return this.service.saveSettings(command, principal.userId)
          }, DOCS.updateSettings)
          .get('/models', ({ context }) => {
            requireLegacyPrincipal(context)
            return this.service.models()
          }, DOCS.models)
          .get('/definitions/:agentCode', ({ context, params }) => {
            requireLegacyPrincipal(context)
            return this.service.definition(agentCodeOf(params))
          }, DOCS.definition)
          .put('/definitions/:agentCode', ({ context, params, rawBody, request }) => {
            const principal = requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const command: AgentDefinitionCommand = {
              modelCode: typeof body.modelCode === 'string' ? body.modelCode : '',
              instructions: typeof body.instructions === 'string' ? body.instructions : '',
              structuredOutput: body.structuredOutput as AgentDefinitionCommand['structuredOutput'],
            }
            return this.service.updateDefinition(agentCodeOf(params), command, principal.userId)
          }, DOCS.updateDefinition)
          .get('/page-prompt', ({ context, request }) => {
            requireLegacyPrincipal(context)
            const pageKey = new URL(request.url).searchParams.get('pageKey') ?? ''
            return this.service.pagePrompt(pageKey)
          }, DOCS.pagePrompt)
          .put('/page-prompt', ({ context, rawBody, request }) => {
            const principal = requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const command: AgentPagePromptCommand = {
              pageKey: typeof body.pageKey === 'string' ? body.pageKey : '',
              prompt: typeof body.prompt === 'string' ? body.prompt : '',
              ...(typeof body.modelCode === 'string' ? { modelCode: body.modelCode } : {}),
            }
            return this.service.savePagePrompt(command, principal.userId)
          }, DOCS.savePagePrompt)
          .post('/pi/chat', ({ context, rawBody, request }) => {
            const principal = requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const request_ = parsePiChatRequest(body)
            const key = chatKeyOf(context, principal)
            return piChatSseResponse(this.piChat, key, request_, request.signal, {
              userId: principal.userId,
              tenantId: visitTenantIdOf(context),
              roles: principal.roles,
            })
          }, DOCS.piChat)
          .post('/pi/tool-result', ({ context, rawBody, request }) => {
            const principal = requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const runId = requireString(body.runId, 'runId')
            const callId = requireString(body.callId, 'callId')
            const error = typeof body.error === 'string' && body.error !== '' ? body.error : undefined
            if (!this.piChat.resolveToolResult(chatKeyOf(context, principal), runId, callId, body.result, error)) {
              throw platformError('notFound', '页面助手工具调用不存在或已结束')
            }
            return { ok: true }
          }, DOCS.piToolResult)
          .post('/structured-output', ({ context, rawBody, request }) => {
            requireLegacyPrincipal(context)
            const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
            const input = body.input
            if (input === null || typeof input !== 'object' || Array.isArray(input)) {
              throw platformError('validation', '结构化生成输入不能为空')
            }
            const command: AgentStructuredOutputRequest = {
              agentCode: typeof body.agentCode === 'string' ? body.agentCode : '',
              input: input as Record<string, unknown>,
            }
            return this.service.structuredOutput(command)
          }, DOCS.structuredOutput)
    return app },
    )
  }
}

function agentCodeOf(params: unknown): string {
  if (params === null || typeof params !== 'object') return ''
  const value = (params as { agentCode?: unknown }).agentCode
  return typeof value === 'string' ? value : ''
}

function jsonObjectOf(rawBody: string, contentType: string | null): Record<string, unknown> {
  const body = receiveJsonBody(rawBody, contentType)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw platformError('validation', '请求体必须是 JSON 对象')
  }
  return body as Record<string, unknown>
}

/** 登录主体 + 实际访问租户 → 工具结果回传必须命中同一个 run。 */
function chatKeyOf(context: HttpContext, principal: { userId: number }): string {
  return `${visitTenantIdOf(context) ?? ''}:${principal.userId}`
}

function requireString(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw platformError('validation', `${what}不能为空`)
  return value
}
