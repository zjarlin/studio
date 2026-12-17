import {
  piChatSseResponse,
  parsePiChatRequest,
  type PiAgentChatEngine,
} from '@zjarlin/system-agent-ui/backend/pi-agent-core'
import type { PagePromptStore } from './page-prompts.ts'
import { PiConfigError, type PiConfigPatch, type PiConfigStore } from './pi-config.ts'

export interface AgentPrincipal {
  readonly tenant: string
  readonly user: string
  readonly role: 'admin' | 'operator' | 'viewer'
  readonly anonymous: boolean
}

/** `/api/agent/*` 的宿主适配；页面提示词、SSE 与工具回传语义都复用 Studio 包。 */
export class AgentController {
  constructor(
    private readonly prompts: PagePromptStore,
    private readonly piConfig: PiConfigStore,
    private readonly engine: PiAgentChatEngine,
  ) {}

  async handle(req: Request, path: string, principal: AgentPrincipal): Promise<Response | undefined> {
    if (path === '/api/agent/page-prompt') return this.pagePrompt(req, principal)
    if (path === '/api/agent/pi-config') return this.piConfigRoute(req, principal)
    if (path === '/api/agent/pi/chat' && req.method === 'POST') return this.chat(req, principal)
    if (path === '/api/agent/pi/tool-result' && req.method === 'POST') return this.toolResult(req, principal)
    return undefined
  }

  private async pagePrompt(req: Request, principal: AgentPrincipal): Promise<Response> {
    if (req.method === 'GET') {
      const pageKey = normalizePageKey(new URL(req.url).searchParams.get('pageKey'))
      if (pageKey === undefined) return problem(400, 'pageKey 不能为空且不能超过 256 个字符')
      return json(await this.prompts.get(principal.tenant, pageKey))
    }
    if (req.method === 'PUT') {
      if (!(principal.role === 'admin' || principal.anonymous)) {
        return problem(403, '仅管理员可修改页面助手提示词')
      }
      const body = await jsonObject(req)
      if (body instanceof Response) return body
      const pageKey = normalizePageKey(typeof body.pageKey === 'string' ? body.pageKey : '')
      if (pageKey === undefined) return problem(400, 'pageKey 不能为空且不能超过 256 个字符')
      const prompt = typeof body.prompt === 'string' ? body.prompt : ''
      if (prompt.length > 32_000) return problem(400, '页面提示词不能超过 32000 个字符')
      const modelCode = typeof body.modelCode === 'string' ? body.modelCode.trim() : ''
      if (modelCode.length > 255) return problem(400, '模型标识不能超过 255 个字符')
      return json(await this.prompts.save(principal.tenant, pageKey, prompt, modelCode, principal.user))
    }
    return problem(405, '请求方法不支持')
  }

  private async piConfigRoute(req: Request, principal: AgentPrincipal): Promise<Response> {
    if (req.method === 'GET') {
      try {
        return json(await this.piConfig.view(principal.tenant))
      } catch {
        return problem(500, '页面助手配置读取失败')
      }
    }
    if (req.method === 'PUT') {
      if (!(principal.role === 'admin' || principal.anonymous === true)) {
        return problem(403, '仅管理员可修改页面助手配置')
      }
      const body = await jsonObject(req)
      if (body instanceof Response) return body
      const patch: PiConfigPatch = {
        ...(own(body, 'baseUrl') ? { baseUrl: body.baseUrl } : {}),
        ...(own(body, 'model') ? { model: body.model } : {}),
        ...(own(body, 'apiKey') ? { apiKey: body.apiKey } : {}),
        ...(own(body, 'clearApiKey') ? { clearApiKey: body.clearApiKey } : {}),
      }
      try {
        return json(await this.piConfig.save(principal.tenant, patch, principal.user))
      } catch (error) {
        if (error instanceof PiConfigError) return problem(400, error.message)
        return problem(500, '页面助手配置保存失败')
      }
    }
    return problem(405, '请求方法不支持')
  }

  private async chat(req: Request, principal: AgentPrincipal): Promise<Response> {
    const body = await jsonObject(req)
    if (body instanceof Response) return body
    let request
    try {
      request = parsePiChatRequest(body)
    } catch (error) {
      const status = typeof (error as { status?: unknown }).status === 'number'
        ? (error as { status: number }).status
        : 400
      return problem(status, error instanceof Error ? error.message : String(error))
    }
    return piChatSseResponse(
      this.engine,
      `${principal.tenant}:${principal.user}`,
      request,
      req.signal,
      {
        userId: principal.user,
        tenantId: principal.tenant,
        roles: [principal.role],
      },
    )
  }

  private async toolResult(req: Request, principal: AgentPrincipal): Promise<Response> {
    const body = await jsonObject(req)
    if (body instanceof Response) return body
    const runId = nonEmpty(body.runId)
    const callId = nonEmpty(body.callId)
    if (runId === undefined || callId === undefined) return problem(400, 'runId 与 callId 不能为空')
    const error = typeof body.error === 'string' && body.error !== '' ? body.error : undefined
    const resolved = this.engine.resolveToolResult(
      `${principal.tenant}:${principal.user}`,
      runId,
      callId,
      body.result,
      error,
    )
    return resolved ? json({ ok: true }) : problem(404, '页面助手工具调用不存在或已结束')
  }
}

async function jsonObject(req: Request): Promise<Record<string, unknown> | Response> {
  let value: unknown
  try {
    value = await req.json()
  } catch {
    return problem(400, '请求体必须是 JSON')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return problem(400, '请求体必须是 JSON 对象')
  }
  return value as Record<string, unknown>
}

function own(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined
}

function normalizePageKey(value: string | null): string | undefined {
  const key = value?.trim() ?? ''
  return key === '' || key.length > 256 ? undefined : key
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text === '' ? undefined : text
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

function problem(status: number, message: string): Response {
  return json({ code: status, msg: message, message }, status)
}
