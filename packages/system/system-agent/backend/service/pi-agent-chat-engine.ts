/**
 * 页面助手的 Pi 通道：把一次聊天请求变成 Pi 会话，并把页面白名单工具调用反送到浏览器。
 *
 * 浏览器没有 Pi SDK（也不该拿到模型凭据），所以工具执行走「SSE 下发调用 → 浏览器 POST 结果」
 * 的双向协议。每个 runId 只属于一个登录主体；工具结果必须由同一主体提交。
 */
import { randomUUID } from 'node:crypto'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import {
  PAGE_AGENT_ATTACHMENT_LIMITS,
  pageAgentAttachmentImage,
  pageAgentAttachmentPrompt,
  type PageAgentAttachment,
} from '../../shared/page-agent-attachments.ts'
import type { PiAgentInputImage, PiAgentTool } from './pi-agent-session.ts'
import type { AgentTool, AgentToolContext } from './agent-tool-registry.ts'

export interface PiChatToolDescriptor {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
}

export interface PiChatMessage {
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly attachments?: readonly PageAgentAttachment[]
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

export interface PiChatToolActivity {
  readonly id: string
  readonly name: string
  readonly args?: unknown
  readonly isError?: boolean
  readonly durationMs?: number
  readonly error?: string
  readonly parentId?: string
}

/** 服务端写回 SSE 的事件；thinking / toolStarted / toolFinished 供过程展示，旧 sink 可不实现。 */
export interface PiChatSink {
  text(delta: string): void
  toolCall(call: PiChatToolCall): void
  done(text: string): void
  error(message: string): void
  thinking?(delta: string): void
  toolStarted?(activity: PiChatToolActivity): void
  toolFinished?(activity: PiChatToolActivity): void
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
  session?: {
    prompt(text: string, options?: PiAgentPromptOptions): Promise<string>
    dispose(): Promise<void>
  } | undefined
  onToolCall?: (call: PiChatToolCall) => void
  disposed: boolean
}

interface PiAgentPromptOptions {
  signal?: AbortSignal
  onText?: (text: string) => void
  onThinking?: (text: string) => void
  onToolStart?: (activity: PiChatToolActivity) => void
  onToolEnd?: (activity: PiChatToolActivity) => void
  images?: PiAgentInputImage[]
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
  prompt(text: string, options?: PiAgentPromptOptions): Promise<string>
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
    const history = request.messages.slice(0, lastIndex).map((message) => ({
      role: message.role,
      content: pageAgentAttachmentPrompt(message.content, message.attachments),
    }))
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
      const final = await session.prompt(pageAgentAttachmentPrompt(last.content, last.attachments), {
        signal: run.abort.signal,
        images: imageInputsOf(last.attachments),
        onText: (delta) => {
          text += delta
          if (!run.disposed) sink.text(delta)
        },
        onThinking: (delta) => {
          if (!run.disposed) sink.thinking?.(delta)
        },
        onToolStart: (activity) => {
          if (!run.disposed) sink.toolStarted?.(activity)
        },
        onToolEnd: (activity) => {
          if (!run.disposed) sink.toolFinished?.(activity)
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
    const message = raw as { role?: unknown; content?: unknown; attachments?: unknown }
    if (message.role !== 'user' && message.role !== 'assistant') throw platformError('validation', '消息角色无效')
    const attachments = parseAttachments(message.attachments)
    if (message.role === 'assistant' && attachments.length > 0) {
      throw platformError('validation', '助手消息不能携带附件')
    }
    if (message.content !== null && typeof message.content !== 'string') {
      throw platformError('validation', '消息内容必须是文本')
    }
    const content = typeof message.content === 'string' ? message.content : ''
    if (content.length > MAX_MESSAGE_CHARS) throw platformError('validation', '消息内容过长')
    if (content.trim() === '' && attachments.length === 0) throw platformError('validation', '消息内容不能为空')
    return {
      role: message.role,
      content,
      ...(attachments.length === 0 ? {} : { attachments }),
    }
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

/** 仅接受受支持图片的 Base64 内联内容，其他文件必须走平台文件引用。 */
function parseAttachments(value: unknown): PageAgentAttachment[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > PAGE_AGENT_ATTACHMENT_LIMITS.count) {
    throw platformError('validation', '附件数量超出范围')
  }
  return value.map((raw) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw platformError('validation', '附件格式无效')
    }
    const item = raw as Record<string, unknown>
    const id = text(item.id, '附件标识', PAGE_AGENT_ATTACHMENT_LIMITS.idChars)
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw platformError('validation', '附件标识格式无效')
    const name = text(item.name, '附件名称', PAGE_AGENT_ATTACHMENT_LIMITS.nameChars)
    if (/[\u0000-\u001f\u007f]/.test(name)) throw platformError('validation', '附件名称包含控制字符')
    const mimeType = optionalText(item.mimeType, '附件类型', PAGE_AGENT_ATTACHMENT_LIMITS.idChars)
      || 'application/octet-stream'
    if (!/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(mimeType)) {
      throw platformError('validation', '附件类型无效')
    }
    const kind = mimeType.toLowerCase().startsWith('image/') ? 'image' : 'file'
    if (item.kind !== kind) throw platformError('validation', '附件类型与内容不一致')
    if (!Number.isInteger(item.size) || (item.size as number) < 0 || (item.size as number) > PAGE_AGENT_ATTACHMENT_LIMITS.fileBytes) {
      throw platformError('validation', '附件大小无效')
    }
    const summary = optionalText(item.summary, '附件摘要', PAGE_AGENT_ATTACHMENT_LIMITS.summaryChars)
    const dataUrl = optionalText(item.dataUrl, '图片内容', PAGE_AGENT_ATTACHMENT_LIMITS.imageDataUrlChars + 128)
    const fileId = optionalText(item.fileId, '文件标识', PAGE_AGENT_ATTACHMENT_LIMITS.idChars)
    if (fileId !== '' && !/^[A-Za-z0-9_-]+$/.test(fileId)) throw platformError('validation', '文件标识格式无效')
    const url = optionalText(item.url, '文件地址', PAGE_AGENT_ATTACHMENT_LIMITS.urlChars)
    if (url !== '' && !validAttachmentUrl(url)) throw platformError('validation', '文件地址无效')
    const attachment: PageAgentAttachment = {
      id,
      name,
      mimeType,
      size: item.size as number,
      kind,
      ...(fileId === '' ? {} : { fileId }),
      ...(url === '' ? {} : { url }),
      ...(summary === '' ? {} : { summary }),
    }
    if (dataUrl === '') return attachment
    if (kind !== 'image') throw platformError('validation', '只有图片可以内联发送')
    const image = pageAgentAttachmentImage({ ...attachment, dataUrl })
    if (image === undefined || !supportedImage(image.mimeType) || !validImageBytes(image.dataUrl)) {
      throw platformError('validation', '图片内容无效')
    }
    return { ...attachment, dataUrl: image.dataUrl }
  })
}

function imageInputsOf(attachments: readonly PageAgentAttachment[] | undefined): PiAgentInputImage[] {
  return (attachments ?? []).flatMap((attachment) => {
    const image = pageAgentAttachmentImage(attachment)
    if (image === undefined) return []
    return [{ data: image.dataUrl.slice(image.dataUrl.indexOf(',') + 1), mimeType: image.mimeType }]
  })
}

function supportedImage(mimeType: string): boolean {
  return ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType)
}

function validImageBytes(dataUrl: string): boolean {
  const mimeType = dataUrl.slice(5, dataUrl.indexOf(';base64,'))
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  if (mimeType === 'image/png') {
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  }
  if (mimeType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === 'image/gif') {
    const signature = bytes.subarray(0, 6).toString('ascii')
    return signature === 'GIF87a' || signature === 'GIF89a'
  }
  if (mimeType === 'image/webp') {
    return bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF'
      && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

function validAttachmentUrl(url: string): boolean {
  if (url.startsWith('/')) return !url.startsWith('//')
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

function optionalText(value: unknown, what: string, max: number): string {
  if (value === undefined) return ''
  if (typeof value !== 'string') throw platformError('validation', `${what}必须是文本`)
  if (value.length > max) throw platformError('validation', `${what}过长`)
  return value
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw platformError('validation', `${what}不能为空`)
  if (value.length > max) throw platformError('validation', `${what}过长`)
  return value
}
