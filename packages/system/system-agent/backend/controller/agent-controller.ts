/**
 * `/agent/*` 旧协议路由。
 *
 * 与 JVM `AgentManagementController` 的六条管理端点一一对应：
 * `settings` / `models` / `definitions/{agentCode}` / `structured-output`。
 * 会话流式端点（`/agent/conversations*`、`/agent/v1/responses`）不在本次范围，
 * 前端两套助手分别走浏览器直连与宿主契约，不调用它们。
 */
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ApiController, defineRouteApp, receiveJsonBody, type RouteApp } from '@zjarlin/platform-http/backend'
import { requireLegacyPrincipal, type LegacyRouteDetail } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type {
  AgentDefinitionCommand,
  AgentProviderSettingsCommand,
  AgentStructuredOutputRequest,
} from '../../shared/agent.ts'
import { AgentService } from '../service/agent-service.ts'

const AGENT_ROUTE_KEY = '/agent'
const AGENT_TAG = '智能体'

const DOCS = {
  settings: { summary: '读取智能体服务商设置', tags: [AGENT_TAG] },
  updateSettings: { summary: '保存智能体服务商设置', tags: [AGENT_TAG] },
  models: { summary: '读取上游模型目录', tags: [AGENT_TAG] },
  definition: { summary: '读取智能体定义', tags: [AGENT_TAG] },
  updateDefinition: { summary: '保存智能体定义', tags: [AGENT_TAG] },
  structuredOutput: { summary: '结构化输出', tags: [AGENT_TAG] },
} as const satisfies Record<string, LegacyRouteDetail>

@Single(ApiController)
export class AgentController extends ApiController {
  readonly routeKey = AGENT_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(AgentService) private readonly service: AgentService) {
    super()
    this.routeApp = defineRouteApp<HttpContext>(this.routeKey, (app) =>
      app
        .get('/settings', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.service.settings()
        }, { detail: DOCS.settings })
        .put('/settings', ({ context, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
          const command: AgentProviderSettingsCommand = {
            baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : '',
            ...(typeof body.apiKey === 'string' ? { apiKey: body.apiKey } : {}),
          }
          return this.service.saveSettings(command, principal.userId)
        }, { detail: DOCS.updateSettings })
        .get('/models', ({ context }) => {
          requireLegacyPrincipal(context)
          return this.service.models()
        }, { detail: DOCS.models })
        .get('/definitions/:agentCode', ({ context, params }) => {
          requireLegacyPrincipal(context)
          return this.service.definition(agentCodeOf(params))
        }, { detail: DOCS.definition })
        .put('/definitions/:agentCode', ({ context, params, rawBody, request }) => {
          const principal = requireLegacyPrincipal(context)
          const body = jsonObjectOf(rawBody, request.headers.get('content-type'))
          const command: AgentDefinitionCommand = {
            modelCode: typeof body.modelCode === 'string' ? body.modelCode : '',
            instructions: typeof body.instructions === 'string' ? body.instructions : '',
            structuredOutput: body.structuredOutput as AgentDefinitionCommand['structuredOutput'],
          }
          return this.service.updateDefinition(agentCodeOf(params), command, principal.userId)
        }, { detail: DOCS.updateDefinition })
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
        }, { detail: DOCS.structuredOutput }),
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
