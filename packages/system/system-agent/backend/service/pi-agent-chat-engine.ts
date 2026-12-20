/**
 * 页面助手的 Pi 通道：把一次聊天请求变成 Pi 会话，并把页面白名单工具调用反送到浏览器。
 *
 * 浏览器没有 Pi SDK（也不该拿到模型凭据），所以工具执行走「SSE 下发调用 → 浏览器 POST 结果」
 * 的双向协议。每个 runId 只属于一个登录主体；工具结果必须由同一主体提交。
 */
import { randomUUID } from 'node:crypto'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { PiAgentTool } from './pi-agent-session.ts'
import type { AgentTool, AgentToolContext } from './agent-tool-registry.ts'

export interface PiChatToolDescriptor {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
}

export interface PiChatMessage {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export interface PiChatRequest {
  readonly runId: string
  readonly pageKey: string
  readonly model?: string
  readonly agentCode?: string
  readonly prompt?: string
  readonly context?: unknown
  readonly messages: readonly PiChatMessage[]
  readonly tools: readonly PiChatToolDescriptor[]
}

export interface PiChatToolCall {
  readonly id: string
  readonly name: string
  readonly arguments: unknown
}

/** 服务端写回 SSE 的四个事件。 */
export interface PiChatSink {
  text(delta: string): void
  toolCall(call: PiChatToolCall): void
  done(text: string): void
  error(message: string): void
}

interface PendingCall {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

interface ActiveRun {
  readonly runKey: string
  readonly abort: AbortController
  readonly pending: Map<string, PendingCall>
  session?: { prompt(text: string, options?: { signal?: AbortSignal; onText?: (text: string) => void }): Promise<string>; dispose(): Promise<void> } | undefined
  onToolCall?: (call: PiChatToolCall) => void
  disposed: boolean
}

const MAX_MESSAGES = 50
const MAX_MESSAGE_CHARS = 32_000
const MAX_TOOLS = 32
const MAX_TOOL_DESCRIPTION = 2_000
const TOOL_TIMEOUT_MS = 120_000

/** 按页面键筛选服务端领域工具；支持精确值及末尾 * 前缀。 */
export function pageServerTools<T extends { pageKeys?: readonly string[] }>(tools: readonly T[], pageKey: string): T[] {
  return tools.filter((tool) => !tool.pageKeys || tool.pageKeys.some((pattern) =>
    pattern.endsWith('*') ? pageKey.startsWith(pattern.slice(0, -1)) : pageKey === pattern))
}

export interface PiChatRuntime {
  open(request: {
    agentCode?: string
    model?: string
    prompt?: string
    context?: unknown
    tools?: readonly PiAgentTool[]
    tenant?: string
  }): Promise<PiAgentSessionHandleLike>
}

interface PiAgentSessionHandleLike {
  prompt(text: string, options?: { signal?: AbortSignal; onText?: (text: string) => void }): Promise<string>
  dispose(): Promise<void>
}

/** 纯引擎：可脱离 Cordis 单测；`PiAgentChatService` 只是带 DI 的包装。 */
export class PiAgentChatEngine {
  private readonly runs = new Map<string, ActiveRun>()
  private readonly runtime: PiChatRuntime
  private readonly serverTools: () => readonly AgentTool[]
  private readonly pagePrompt: (
    pageKey: string,
    context: Omit<AgentToolContext, 'signal'>,
  ) => Promise<{ prompt: string; modelCode: string } | null>

  constructor(
    runtime: PiChatRuntime,
    serverTools: () => readonly AgentTool[] = () => [],
    pagePrompt: (
      pageKey: string,
      context: Omit<AgentToolContext, 'signal'>,
    ) => Promise<{ prompt: string; modelCode: string } | null> = async () => null,
  ) {
    this.runtime = runtime
    this.serverTools = serverTools
    this.pagePrompt = pagePrompt
  }

  /** 启动一次聊天；所有失败都通过 sink.error 报告（此时 SSE 已经建立）。 */
  async start(
    key: string,
    request: PiChatRequest,
    sink: PiChatSink,
    signal?: AbortSignal,
    toolContext: Omit<AgentToolContext, 'signal'> = { userId: 0, tenantId: null, roles: [] },
  ): Promise<void> {
    const runKey = runKeyOf(key, request.runId)
    if (this.runs.has(runKey)) throw platformError('validation', '本次页面助手会话已在进行')
    let lastIndex = -1
    for (let index = request.messages.length - 1; index >= 0; index -= 1) {
      if (request.messages[index]!.role === 'user') { lastIndex = index; break }
    }
    if (lastIndex < 0) throw platformError('validation', '缺少当前用户消息')
    const last = request.messages[lastIndex]!
    const history = request.messages.slice(0, lastIndex).map((message) => ({ role: message.role, content: message.content }))
    const run: ActiveRun = {
      runKey,
      abort: new AbortController(),
      pending: new Map(),
      onToolCall: (call) => sink.toolCall(call),
      disposed: false,
    }
    this.runs.set(runKey, run)
    const abort = () => { this.cancel(key, request.runId) }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const serverTools: PiAgentTool[] = pageServerTools(this.serverTools(), request.pageKey).map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
        execute: (args, toolSignal) => tool.execute(args, { ...toolContext, signal: toolSignal }),
      }))
      const serverNames = new Set(serverTools.map((tool) => tool.name))
      const browserTools: PiAgentTool[] = request.tools
        .filter((tool) => !serverNames.has(tool.name))
        .map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
          execute: (args, toolSignal) => this.callBrowserTool(run, tool.name, args, toolSignal),
        }))
      const tools = [...serverTools, ...browserTools]
      // 页面没有随请求带提示词/模型时，回退到后台保存的页面提示词（同一 pageKey）。
      const saved = await this.pagePrompt(request.pageKey, toolContext).catch(() => null)
      const prompt = request.prompt?.trim() || saved?.prompt || undefined
      const model = request.model?.trim() || saved?.modelCode || undefined
      const tenant = toolContext.tenantId?.trim()
      const session = await this.runtime.open({
        ...(request.agentCode === undefined ? {} : { agentCode: request.agentCode }),
        ...(model === undefined ? {} : { model }),
        ...(prompt === undefined ? {} : { prompt }),
        ...(tenant === undefined || tenant === '' ? {} : { tenant }),
        context: {
          pageKey: request.pageKey,
          ...(request.context === undefined ? {} : { context: request.context }),
          ...(history.length === 0 ? {} : { history }),
        },
        tools,
      })
      if (run.disposed) { await session.dispose(); return }
      run.session = session
      let text = ''
      const final = await session.prompt(last.content, {
        signal: run.abort.signal,
        onText: (delta) => {
          text += delta
          if (!run.disposed) sink.text(delta)
        },
      })
      if (!run.disposed) sink.done(final || text)
    } catch (error) {
      if (!run.disposed) sink.error(error instanceof Error ? error.message : String(error))
    } finally {
      signal?.removeEventListener('abort', abort)
      await this.cleanup(runKey, run)
    }
  }

  /** 浏览器提交工具结果；runId + callId 必须属于同一个登录主体。 */
  resolveToolResult(key: string, runId: string, callId: string, result: unknown, error?: string): boolean {
    const run = this.runs.get(runKeyOf(key, runId))
    const pending = run?.pending.get(callId)
    if (run === undefined || pending === undefined) return false
    run.pending.delete(callId)
    clearTimeout(pending.timer)
    if (error !== undefined && error !== '') pending.reject(new Error(error))
    else pending.resolve(result)
    return true
  }

  /** 取消进行中的会话（浏览器断开或用户取消）。 */
  cancel(key: string, runId: string): void {
    const runKey = runKeyOf(key, runId)
    const run = this.runs.get(runKey)
    if (run === undefined) return
    run.disposed = true
    run.abort.abort()
    for (const [callId, pending] of run.pending) {
      clearTimeout(pending.timer)
      pending.reject(new DOMException('Request cancelled', 'AbortError'))
      run.pending.delete(callId)
    }
  }

  private callBrowserTool(run: ActiveRun, name: string, args: unknown, signal: AbortSignal): Promise<unknown> {
    if (run.disposed) return Promise.reject(new DOMException('Request cancelled', 'AbortError'))
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        run.pending.delete(id)
        reject(new Error(`工具调用超时：${name}`))
      }, TOOL_TIMEOUT_MS)
      run.pending.set(id, {
        resolve,
        reject: (error) => { clearTimeout(timer); reject(error) },
        timer,
      })
      // 工具调用事件由 controller 写进 SSE；这里的 sink 通过 run 上的回调注入。
      run.onToolCall?.({ id, name, arguments: args })
      const abort = () => {
        const pending = run.pending.get(id)
        if (pending === undefined) return
        run.pending.delete(id)
        clearTimeout(pending.timer)
        pending.reject(new DOMException('Request cancelled', 'AbortError'))
      }
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
    })
  }

  private async cleanup(runKey: string, run: ActiveRun): Promise<void> {
    for (const pending of run.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('页面助手会话已结束'))
    }
    run.pending.clear()
    const session = run.session
    run.session = undefined
    if (session !== undefined) await session.dispose().catch(() => {})
    this.runs.delete(runKey)
  }
}

function runKeyOf(key: string, runId: string): string {
  return `${key}\u0000${runId}`
}

/** 校验并归一浏览器提交的请求体；超过边界的请求直接 400。 */
export function parsePiChatRequest(body: Record<string, unknown>): PiChatRequest {
  const runId = text(body.runId, 'runId', 128)
  const pageKey = text(body.pageKey, 'pageKey', 256)
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (messages.length === 0 || messages.length > MAX_MESSAGES) throw platformError('validation', '消息数量超出范围')
  const parsedMessages: PiChatMessage[] = messages.map((raw) => {
    if (raw === null || typeof raw !== 'object') throw platformError('validation', '消息格式无效')
    const message = raw as { role?: unknown; content?: unknown }
    if (message.role !== 'user' && message.role !== 'assistant') throw platformError('validation', '消息角色无效')
    const content = text(message.content, '消息内容', MAX_MESSAGE_CHARS)
    return { role: message.role, content }
  })
  if (!parsedMessages.some((message) => message.role === 'user')) {
    throw platformError('validation', '缺少当前用户消息')
  }
  const tools = Array.isArray(body.tools) ? body.tools : []
  if (tools.length > MAX_TOOLS) throw platformError('validation', '工具数量超出范围')
  const parsedTools: PiChatToolDescriptor[] = tools.map((raw) => {
    if (raw === null || typeof raw !== 'object') throw platformError('validation', '工具格式无效')
    const tool = raw as { name?: unknown; description?: unknown; parameters?: unknown }
    const name = text(tool.name, '工具名', 64)
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)) throw platformError('validation', `工具名无效：${name}`)
    const description = typeof tool.description === 'string' ? tool.description.slice(0, MAX_TOOL_DESCRIPTION) : ''
    const parameters = tool.parameters !== null && typeof tool.parameters === 'object' && !Array.isArray(tool.parameters)
      ? tool.parameters as Record<string, unknown>
      : { type: 'object', properties: {}, additionalProperties: false }
    return { name, description, parameters }
  })
  return {
    runId,
    pageKey,
    messages: parsedMessages,
    tools: parsedTools,
    ...(body.model === undefined ? {} : { model: text(body.model, 'model', 255) }),
    ...(body.agentCode === undefined ? {} : { agentCode: text(body.agentCode, 'agentCode', 128) }),
    ...(body.prompt === undefined ? {} : { prompt: text(body.prompt, 'prompt', MAX_MESSAGE_CHARS) }),
    ...(body.context === undefined ? {} : { context: body.context }),
  }
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw platformError('validation', `${what}不能为空`)
  if (value.length > max) throw platformError('validation', `${what}过长`)
  return value
}
