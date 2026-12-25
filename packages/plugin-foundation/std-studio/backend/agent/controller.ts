import {
  piChatSseResponse,
  parsePiChatRequest,
  type PiAgentChatEngine,
} from '@zjarlin/system-agent-ui/backend/pi-agent-core'
import type { PagePromptStore } from './page-prompts.ts'
import { PiConfigError, type PiConfigPatch, type PiConfigStore, type PiConfigView } from './pi-config.ts'

export interface AgentPrincipal {
  readonly tenant: string
  readonly user: string
  readonly role: 'admin' | 'operator' | 'viewer'
  readonly anonymous: boolean
}

/** `/api/agent/*` 的宿主适配；页面提示词、SSE 与工具回传语义都复用 Studio 包。 */
type AgentCredentialConfig = { readonly baseUrl?: string; readonly apiKey?: string }

export class AgentController {
  constructor(
    private readonly prompts: PagePromptStore,
    private readonly piConfig: PiConfigStore,
    private readonly engine: PiAgentChatEngine,
    private readonly loadCodexConfig?: () => Promise<AgentCredentialConfig | undefined>,
  ) {}

  async handle(req: Request, path: string, principal: AgentPrincipal): Promise<Response | undefined> {
    if (path === '/api/agent/settings') return this.settingsRoute(req, principal)
    if (path === '/api/agent/models') return this.modelsRoute(req, principal)
    if (path === '/api/agent/page-prompt') return this.pagePrompt(req, principal)
    if (path === '/api/agent/pi-config') return this.piConfigRoute(req, principal)
    if (path === '/api/agent/pi/chat' && req.method === 'POST') return this.chat(req, principal)
    if (path === '/api/agent/pi/tool-result' && req.method === 'POST') return this.toolResult(req, principal)
    return undefined
  }

  private settingsView(view: PiConfigView) {
    return {
      baseUrl: view.baseUrl,
      apiKeyConfigured: view.apiKeyConfigured,
      apiKeyMasked: view.apiKeyMasked,
    }
  }

  private async settingsRoute(req: Request, principal: AgentPrincipal): Promise<Response> {
    if (req.method === 'GET') return json(this.settingsView(await this.piConfig.view(principal.tenant)))
    if (req.method !== 'PUT') return problem(405, '请求方法不支持')
    if (!(principal.role === 'admin' || principal.anonymous)) {
      return problem(403, '仅管理员可修改页面助手配置')
    }
    const body = await jsonObject(req)
    if (body instanceof Response) return body
    const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim().replace(/\/+$/, '') : ''
    if (baseUrl === '') return problem(400, 'Base URL 不能为空')
    const current = await this.piConfig.view(principal.tenant)
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
    if (!current.apiKeyConfigured && apiKey === '') return problem(400, '首次保存必须填写 API Key')
    try {
      const saved = await this.piConfig.save(principal.tenant, {
        baseUrl,
        ...(apiKey === '' ? {} : { apiKey }),
      }, principal.user)
      return json(this.settingsView(saved))
    } catch (error) {
      if (error instanceof PiConfigError) return problem(400, error.message)
      return problem(500, '页面助手配置保存失败')
    }
  }

  private async modelsRoute(req: Request, principal: AgentPrincipal): Promise<Response> {
    if (req.method !== 'GET') return problem(405, '请求方法不支持')
    let saved: AgentCredentialConfig | undefined
    try {
      saved = await this.piConfig.load(principal.tenant)
    } catch {
      return problem(500, '页面助手配置读取失败')
    }
    let codex: AgentCredentialConfig | undefined
    if (saved?.baseUrl === undefined || saved.apiKey === undefined) {
      try { codex = await this.loadCodexConfig?.() } catch { codex = undefined }
    }
    const baseUrl = saved?.baseUrl?.trim() || codex?.baseUrl?.trim() || ''
    const apiKey = saved?.apiKey?.trim() || codex?.apiKey?.trim() || ''
    if (baseUrl === '' || apiKey === '') {
      return problem(400, '请先保存 Base URL 和 API Key，再读取模型')
    }
    try {
      const endpoint = `${normalizeModelBaseUrl(baseUrl)}/v1/models`
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) return problem(502, `读取上游模型失败（HTTP ${response.status}）`)
      const payload = await response.json() as { data?: unknown }
      if (!Array.isArray(payload.data)) return problem(502, '上游模型响应缺少 data 数组')
      const ids = [...new Set(payload.data.flatMap((item) => {
        const id = item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id.trim()
          : ''
        return id === '' ? [] : [id]
      }))].sort((left, right) => left.localeCompare(right))
      return json(ids.map((id) => ({ id })))
    } catch {
      return problem(502, '读取上游模型失败')
    }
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
      // body.modelCode 缺省沿用已存模型；显式空串才算清空。
      const modelCode = typeof body.modelCode === 'string' ? body.modelCode.trim() : undefined
      if (modelCode !== undefined && modelCode.length > 255) return problem(400, '模型标识不能超过 255 个字符')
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


function normalizeModelBaseUrl(value: string): string {
  const normalized = value.trim().replace(/\/+$/, '').replace(/\/v1$/i, '')
  const parsed = new URL(normalized)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 必须是 HTTP 或 HTTPS 地址')
  }
  return normalized
}
