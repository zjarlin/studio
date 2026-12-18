/** OpenAI-compatible OpenSky gateway.
 *
 * The module deliberately only uses Web APIs. Hosts provide screenshots,
 * action execution, and grounding through the small interfaces below.
 */

export type JsonObject = Record<string, unknown>

/** 网关只依赖可调用的 fetch 函数，不要求宿主运行时提供 Bun 的 fetch.preconnect 静态成员。 */
export type GatewayFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface Action {
  type: string
  [key: string]: unknown
}

export interface FrameSnapshot {
  image: string | Uint8Array
  width: number
  height: number
  mimeType?: string
  sequence?: number
  capturedAt?: number
  metadata?: Record<string, unknown>
}

export interface FrameProvider {
  getFrame(signal?: AbortSignal): Promise<FrameSnapshot>
}

export interface ActionExecutionRecord {
  action: Action
  ok: boolean
  error?: string
  [key: string]: unknown
}

export interface ActionExecutionResult {
  completed?: readonly ActionExecutionRecord[]
  [key: string]: unknown
}

export interface ActionExecutor {
  execute(actions: readonly Action[], signal?: AbortSignal): Promise<ActionExecutionResult>
}

export interface GroundingRequest {
  frame: FrameSnapshot
  query?: string
  labels?: readonly string[]
  metadata?: Record<string, unknown>
}

export interface GroundingResult {
  [key: string]: unknown
}

export interface GroundingProvider {
  ground(input: GroundingRequest, signal?: AbortSignal): Promise<GroundingResult>
}

export interface ToolCall {
  id?: string
  type?: string
  function: {
    name?: string
    arguments: string
  }
  index?: number
}

export interface ChatHistoryMessage {
  role: "system" | "user" | "assistant" | "tool"
  content?: unknown
  name?: string
  tool_calls?: readonly ToolCall[]
  tool_call_id?: string
}

export interface Usage {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  input_tokens?: number
  output_tokens?: number
  [key: string]: unknown
}

export interface GatewayActionEvent {
  type: "action"
  actions: readonly Action[]
  thought?: string
  message?: string
  terminal?: boolean
}

export type GatewayEvent =
  | { type: "thought"; text: string }
  | { type: "message"; text: string; preview?: string }
  | GatewayActionEvent
  | { type: "usage"; usage: Usage }
  | { type: "done"; action?: Action }

export interface OpenAICompatOptions {
  baseUrl: string
  model: string
  apiKey?: string
  fetch?: GatewayFetch
  format?: "json" | "compact"
  stateful?: boolean
  latestFrame?: boolean
  systemPrompt?: string
  temperature?: number
  maxTokens?: number
  stream?: boolean
  streamOptions?: boolean
  frameProvider?: FrameProvider
}

export interface ChatTurnInput {
  task: string
  frame?: FrameSnapshot
  history?: readonly ChatHistoryMessage[]
  metadata?: Record<string, unknown>
  signal?: AbortSignal
}

export interface OpenAIRequestOptions {
  baseUrl: string
  model: string
  messages: readonly ChatHistoryMessage[]
  apiKey?: string
  stream?: boolean
  temperature?: number
  maxTokens?: number
  streamOptions?: boolean
  format?: "json" | "compact"
}

export interface BuiltOpenAIRequest {
  url: string
  init: RequestInit
  payload: JsonObject
}

const ACTION_TYPES = [
  "open_app", "click", "double_click", "right_click", "move", "drag",
  "scroll", "type", "key", "wait", "annotate", "ask", "done",
] as const

export const DESKTOP_TOOL_DEFINITION = {
  type: "function",
  function: {
    name: "desktop",
    description:
      "Perform 1-8 ordered desktop actions. Coordinates x, y, to_x, and to_y are normalized integers in [0, 1000], origin at the top-left. Inspect the updated frame before the next batch.",
    parameters: {
      type: "object",
      required: ["steps"],
      properties: {
        thought: { type: "string", description: "Brief reasoning." },
        message: { type: "string", description: "Optional user-facing status." },
        steps: {
          type: "array",
          minItems: 1,
          maxItems: 8,
          items: {
            type: "object",
            required: ["type"],
            properties: {
              type: { type: "string", enum: ACTION_TYPES },
              x: { type: "integer", minimum: 0, maximum: 1000 },
              y: { type: "integer", minimum: 0, maximum: 1000 },
              to_x: { type: "integer", minimum: 0, maximum: 1000 },
              to_y: { type: "integer", minimum: 0, maximum: 1000 },
              text: { type: "string" },
              keys: { type: "string" },
              amount: { type: "integer" },
              duration_ms: { type: "integer", minimum: 0, maximum: 15000 },
              shape: { type: "string", enum: ["circle", "arrow", "rect", "highlight", "text"] },
              label: { type: "string" },
            },
          },
        },
      },
    },
  },
} as const

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "")
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const base = trimBaseUrl(baseUrl)
  if (base.endsWith("/chat/completions")) return base
  if (base.endsWith("/v1") || base.endsWith("/v1beta") || base.endsWith("/api/v1")) {
    return `${base}/chat/completions`
  }
  return `${base}/v1/chat/completions`
}

export function buildModelsUrl(baseUrl: string): string {
  let base = trimBaseUrl(baseUrl)
  if (base.endsWith("/chat/completions")) base = base.slice(0, -"/chat/completions".length)
  if (base.endsWith("/v1") || base.endsWith("/v1beta") || base.endsWith("/api/v1")) return `${base}/models`
  return `${base}/v1/models`
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length))
    binary += String.fromCharCode(...chunk)
  }
  return globalThis.btoa(binary)
}

export function frameDataUrl(frame: FrameSnapshot): string {
  if (typeof frame.image === "string") {
    if (frame.image.startsWith("data:")) return frame.image
    return `data:${frame.mimeType ?? "image/png"};base64,${frame.image}`
  }
  return `data:${frame.mimeType ?? "image/png"};base64,${bytesToBase64(frame.image)}`
}

function frameMessage(task: string, frame?: FrameSnapshot): ChatHistoryMessage {
  if (!frame) return { role: "user", content: task }
  return {
    role: "user",
    content: [
      { type: "text", text: task },
      { type: "image_url", image_url: { url: frameDataUrl(frame) } },
    ],
  }
}

export function buildOpenAIRequest(options: OpenAIRequestOptions): BuiltOpenAIRequest {
  const stream = options.stream ?? true
  const payload: JsonObject = {
    model: options.model,
    messages: options.messages,
    tools: [DESKTOP_TOOL_DEFINITION],
    tool_choice: { type: "function", function: { name: "desktop" } },
    stream,
  }
  if (options.temperature !== undefined) payload.temperature = options.temperature
  if (options.maxTokens !== undefined) payload.max_tokens = options.maxTokens
  if (stream && (options.streamOptions ?? true)) payload.stream_options = { include_usage: true }
  if (options.format === "compact") {
    delete payload.tools
    delete payload.tool_choice
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream, application/json",
  }
  if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
  return {
    url: buildChatCompletionsUrl(options.baseUrl),
    init: { method: "POST", headers, body: JSON.stringify(payload) },
    payload,
  }
}

export const buildChatRequest = buildOpenAIRequest

/** Incremental SSE parser with UTF-8 and multi-line data support. */
export class SseParser {
  private buffer = ""
  private dataLines: string[] = []
  private decoder = new TextDecoder()

  feed(chunk: string | Uint8Array): string[] {
    this.buffer += typeof chunk === "string" ? chunk : this.decoder.decode(chunk, { stream: true })
    return this.consumeLines()
  }

  finish(): string[] {
    this.buffer += this.decoder.decode()
    const events = this.consumeLines(true)
    if (this.dataLines.length > 0) {
      events.push(this.dataLines.join("\n"))
      this.dataLines = []
    }
    return events
  }

  reset(): void {
    this.buffer = ""
    this.dataLines = []
    this.decoder = new TextDecoder()
  }

  private consumeLines(flush = false): string[] {
    const events: string[] = []
    let newline = this.buffer.indexOf("\n")
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, "")
      this.buffer = this.buffer.slice(newline + 1)
      this.consumeLine(line, events)
      newline = this.buffer.indexOf("\n")
    }
    if (flush && this.buffer.length > 0) {
      this.consumeLine(this.buffer.replace(/\r$/, ""), events)
      this.buffer = ""
    }
    return events
  }

  private consumeLine(line: string, events: string[]): void {
    if (line.length === 0) {
      if (this.dataLines.length > 0) {
        events.push(this.dataLines.join("\n"))
        this.dataLines = []
      }
      return
    }
    if (line.startsWith(":")) return
    if (line.startsWith("data:")) {
      const value = line.slice(5)
      this.dataLines.push(value.startsWith(" ") ? value.slice(1) : value)
    }
  }
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

export interface ParsedOpenAIEvent {
  content: string
  toolCalls: ToolCall[]
  usage?: Usage
  error?: string
}

export function parseOpenAIEvent(event: unknown, streaming = true): ParsedOpenAIEvent {
  if (!isRecord(event)) return { content: "", toolCalls: [] }
  if (event.error !== undefined) {
    const error = isRecord(event.error) ? stringValue(event.error.message) : String(event.error)
    return { content: "", toolCalls: [], error: error ?? "Provider returned an error" }
  }
  const usage = isRecord(event.usage) ? event.usage as Usage : undefined
  const choices = Array.isArray(event.choices) ? event.choices : []
  const first = choices[0]
  if (!isRecord(first)) return { content: "", toolCalls: [], usage }
  const message = isRecord(streaming ? first.delta : first.message)
    ? (streaming ? first.delta : first.message) as JsonObject
    : undefined
  if (!message) return { content: "", toolCalls: [], usage }
  let content = ""
  if (typeof message.content === "string") content = message.content
  else if (Array.isArray(message.content)) {
    content = message.content.map((part) => {
      if (typeof part === "string") return part
      return isRecord(part) && typeof part.text === "string" ? part.text : ""
    }).join("")
  }
  const toolCalls: ToolCall[] = []
  if (Array.isArray(message.tool_calls)) {
    for (let position = 0; position < message.tool_calls.length; position += 1) {
      const raw = message.tool_calls[position]
      if (!isRecord(raw)) continue
      const fn = isRecord(raw.function) ? raw.function : {}
      toolCalls.push({
        id: stringValue(raw.id),
        type: stringValue(raw.type) ?? "function",
        index: numberValue(raw.index, position),
        function: {
          name: stringValue(fn.name),
          arguments: stringValue(fn.arguments) ?? "",
        },
      })
    }
  }
  return { content, toolCalls, usage }
}

class JsonObjectStream {
  private parts: string[] = []
  private depth = 0
  private inString = false
  private escaped = false

  feed(chunk: string): string[] {
    const objects: string[] = []
    let start = 0
    for (let index = 0; index < chunk.length; index += 1) {
      const char = chunk[index]
      if (char === undefined) continue
      if (this.depth === 0) {
        if (char === "{") {
          this.depth = 1
          start = index
        }
      } else if (this.inString) {
        if (this.escaped) this.escaped = false
        else if (char === "\\") this.escaped = true
        else if (char === '"') this.inString = false
      } else if (char === '"') this.inString = true
      else if (char === "{") this.depth += 1
      else if (char === "}") {
        this.depth -= 1
        if (this.depth === 0) {
          this.parts.push(chunk.slice(start, index + 1))
          objects.push(this.parts.join(""))
          this.parts = []
        }
      }
    }
    if (this.depth > 0 && chunk.length > 0) this.parts.push(chunk.slice(start))
    return objects
  }
}

function terminalAction(action: Action): boolean {
  return action.type === "done" || action.type === "ask"
}

function actionsFromPayload(value: unknown): { actions: Action[]; thought?: string; message?: string } {
  if (!isRecord(value)) throw new Error("Desktop tool arguments must be a JSON object")
  const thought = stringValue(value.thought)
  const message = stringValue(value.message)
  let rawActions: unknown = value.steps ?? value.actions
  if (!Array.isArray(rawActions) && isRecord(value.action)) rawActions = [value.action]
  if (!Array.isArray(rawActions)) {
    if (typeof value.type === "string") rawActions = [value]
    else throw new Error("Desktop tool arguments must contain steps")
  }
  const actionItems = rawActions as readonly unknown[]
  const actions: Action[] = actionItems.filter(isRecord).map((action) => {
    const type = stringValue(action.type) ?? stringValue(action.action)
    if (!type) throw new Error("Desktop action is missing type")
    return { ...action, type }
  })
  if (actions.length === 0) throw new Error("Desktop tool arguments contain no actions")
  if (actions.length > 8) throw new Error("Desktop tool arguments contain more than 8 actions")
  return { actions, thought, message }
}

function parseCompactLine(line: string): { action?: Action; thought?: string } {
  const text = line.trim().replace(/^[-*]\s+/, "")
  if (!text || text.startsWith("```") || /^think\s*:/i.test(text)) {
    return /^think\s*:/i.test(text) ? { thought: text.replace(/^think\s*:/i, "").trim() } : {}
  }
  const match = /^(click|double_click|doubleclick|right_click|rightclick|move|drag|scroll|type|write|key|press|hotkey|wait|sleep|annotate|ask|done|finish)\b\s*(.*)$/i.exec(text)
  if (!match) return {}
  const command = match[1]?.toLowerCase()
  const rest = match[2] ?? ""
  if (!command) return {}
  const alias: Record<string, string> = {
    doubleclick: "double_click", rightclick: "right_click", write: "type",
    press: "key", hotkey: "key", sleep: "wait", finish: "done",
  }
  const type = alias[command] ?? command
  if (type === "type" || type === "key" || type === "ask" || type === "done") {
    return { action: { type, ...(type === "key" ? { keys: rest } : { text: rest }) } }
  }
  const numbers = rest.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []
  if (type === "click" || type === "double_click" || type === "right_click" || type === "move") {
    if (numbers.length < 2) return {}
    return { action: { type, x: numbers[0], y: numbers[1], ...(rest.replace(/-?\d+(?:\.\d+)?\s*-?\d+(?:\.\d+)?/, "").trim() ? { label: rest.replace(/-?\d+(?:\.\d+)?\s*-?\d+(?:\.\d+)?/, "").trim() } : {}) } }
  }
  if (type === "drag") {
    if (numbers.length < 4) return {}
    return { action: { type, x: numbers[0], y: numbers[1], to_x: numbers[2], to_y: numbers[3] } }
  }
  if (type === "scroll") return numbers.length > 0 ? { action: { type, amount: numbers[0] } } : {}
  if (type === "wait") return numbers.length > 0 ? { action: { type, duration_ms: numbers[0] } } : {}
  if (type === "annotate") return { action: { type, text: rest } }
  return {}
}

function terminalSlice(actions: Action[]): { actions: Action[]; terminal?: Action } {
  const index = actions.findIndex(terminalAction)
  if (index < 0) return { actions }
  return { actions: actions.slice(0, index + 1), terminal: actions[index] }
}

function appendAssistantState(
  history: ChatHistoryMessage[],
  content: string,
  toolCalls: ToolCall[],
  actions: Action[],
): void {
  if (toolCalls.length > 0) {
    history.push({ role: "assistant", content: content || undefined, tool_calls: toolCalls })
    const result = JSON.stringify({ actions })
    for (const call of toolCalls) {
      if (call.id) history.push({ role: "tool", tool_call_id: call.id, content: result })
    }
  } else if (content) {
    history.push({ role: "assistant", content })
  }
}

export class OpenAICompatGateway {
  private readonly options: OpenAICompatOptions
  private readonly requestFetch: GatewayFetch
  private history: ChatHistoryMessage[] = []
  private latest?: FrameSnapshot

  constructor(options: OpenAICompatOptions) {
    this.options = { ...options }
    this.requestFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  }

  setLatestFrame(frame: FrameSnapshot): void {
    this.latest = frame
  }

  getLatestFrame(): FrameSnapshot | undefined {
    return this.latest
  }

  reset(): void {
    this.history = []
    this.latest = undefined
  }

  getHistory(): readonly ChatHistoryMessage[] {
    return this.history
  }

  private async selectFrame(input: ChatTurnInput): Promise<FrameSnapshot | undefined> {
    if (input.frame) this.latest = input.frame
    if (this.options.latestFrame) {
      if (!this.latest && this.options.frameProvider) this.latest = await this.options.frameProvider.getFrame(input.signal)
      return this.latest
    }
    if (input.frame) return input.frame
    if (this.options.frameProvider) return this.options.frameProvider.getFrame(input.signal)
    return undefined
  }

  private messagesFor(input: ChatTurnInput, frame: FrameSnapshot | undefined): ChatHistoryMessage[] {
    const messages: ChatHistoryMessage[] = []
    if (this.options.systemPrompt) messages.push({ role: "system", content: this.options.systemPrompt })
    const prior = this.options.stateful === false ? (input.history ?? []) : this.history
    messages.push(...prior)
    messages.push(frameMessage(input.task, frame))
    return messages
  }

  buildRequest(input: ChatTurnInput, frame?: FrameSnapshot): BuiltOpenAIRequest {
    const selected = frame ?? input.frame
    const messages = this.messagesFor(input, selected)
    return buildOpenAIRequest({
      baseUrl: this.options.baseUrl,
      model: this.options.model,
      apiKey: this.options.apiKey,
      messages,
      stream: this.options.stream ?? true,
      temperature: this.options.temperature,
      maxTokens: this.options.maxTokens,
      streamOptions: this.options.streamOptions,
      format: this.options.format,
    })
  }

  async *stream(input: ChatTurnInput): AsyncGenerator<GatewayEvent> {
    const frame = await this.selectFrame(input)
    const request = this.buildRequest(input, frame)
    const init: RequestInit = { ...request.init, signal: input.signal }
    const response = await this.requestFetch(request.url, init)
    if (!response.ok) {
      const body = await response.text().catch(() => "")
      throw new Error(`OpenAI-compatible API error ${response.status}: ${body || response.statusText}`)
    }

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? ""
    const isSse = contentType.includes("text/event-stream")
    const contentParts: string[] = []
    const toolCalls = new Map<number, ToolCall>()
    const jsonStream = new JsonObjectStream()
    let compactBuffer = ""
    let stopped = false
    let streamEnded = false
    let emittedText = false
    let terminal: Action | undefined
    let thought = ""
    let message = ""
    let parsedAny = false
    const format = this.options.format

    const emitActions = async function* (payload: { actions: Action[]; thought?: string; message?: string }): AsyncGenerator<GatewayEvent> {
      const sliced = terminalSlice(payload.actions)
      const actionEvent: GatewayActionEvent = {
        type: "action", actions: sliced.actions, terminal: Boolean(sliced.terminal),
        ...(payload.thought ? { thought: payload.thought } : {}),
        ...(payload.message ? { message: payload.message } : {}),
      }
      yield actionEvent
      if (sliced.terminal) yield { type: "done", action: sliced.terminal }
    }

    const handleContent = async function* (part: string): AsyncGenerator<GatewayEvent> {
      if (stopped || !part) return
      contentParts.push(part)
      if (format === "compact") {
        compactBuffer += part
        let newline = compactBuffer.indexOf("\n")
        while (newline >= 0 && !stopped) {
          const line = compactBuffer.slice(0, newline)
          compactBuffer = compactBuffer.slice(newline + 1)
          const parsed = parseCompactLine(line)
          if (parsed.thought) {
            thought = parsed.thought
            yield { type: "thought", text: parsed.thought }
          }
          if (parsed.action) {
            parsedAny = true
            const actionEvents = emitActions({ actions: [parsed.action], thought })
            for await (const event of actionEvents) yield event
            if (terminalAction(parsed.action)) {
              terminal = parsed.action
              stopped = true
            }
          }
          newline = compactBuffer.indexOf("\n")
        }
      } else {
        const objects = jsonStream.feed(part)
        for (const objectText of objects) {
          let parsed: unknown
          try { parsed = JSON.parse(objectText) } catch { continue }
          if (!isRecord(parsed)) continue
          parsedAny = true
          if (typeof parsed.thought === "string") {
            thought = parsed.thought
            yield { type: "thought", text: thought }
          }
          if (typeof parsed.message === "string") {
            message = parsed.message
            yield { type: "message", text: message }
          }
          if (parsed.steps !== undefined || parsed.actions !== undefined || parsed.action !== undefined || typeof parsed.type === "string") {
            const actionEvents = emitActions(actionsFromPayload(parsed))
            for await (const event of actionEvents) yield event
            const actions = actionsFromPayload(parsed).actions
            const sliced = terminalSlice(actions)
            if (sliced.terminal) {
              terminal = sliced.terminal
              stopped = true
            }
          }
        }
      }
    }.bind(this)

    const handleEvent = async function* (event: unknown, streaming: boolean): AsyncGenerator<GatewayEvent> {
      const parsed = parseOpenAIEvent(event, streaming)
      if (parsed.error) throw new Error(`Provider error: ${parsed.error}`)
      if (parsed.usage) yield { type: "usage", usage: parsed.usage }
      if (parsed.content && !stopped) {
        for await (const output of handleContent(parsed.content)) yield output
        if (format !== "compact" && !parsedAny && !stopped) {
          emittedText = true
          yield { type: "message", text: parsed.content, preview: contentParts.join("") }
        }
      }
      for (const call of parsed.toolCalls) {
        const index = call.index ?? 0
        const existing = toolCalls.get(index) ?? { id: "", type: "function", function: { name: "", arguments: "" }, index }
        if (call.id) existing.id = call.id
        if (call.type) existing.type = call.type
        if (call.function.name) existing.function.name = streaming ? `${existing.function.name ?? ""}${call.function.name}` : call.function.name
        existing.function.arguments += call.function.arguments
        toolCalls.set(index, existing)
      }
    }.bind(this)

    if (isSse || (response.body && contentType === "")) {
      const parser = new SseParser()
      if (response.body) {
        const reader = response.body.getReader()
        try {
          while (!stopped && !streamEnded) {
            const item = await reader.read()
            if (item.done) break
            for (const payload of parser.feed(item.value)) {
              if (payload === "[DONE]") { streamEnded = true; break }
              if (!payload) continue
              let event: unknown
              try { event = JSON.parse(payload) } catch { continue }
              for await (const output of handleEvent(event, true)) yield output
              if (stopped) break
            }
          }
          if (!stopped && !streamEnded) {
            for (const payload of parser.finish()) {
              if (payload === "[DONE]") { streamEnded = true; break }
              if (!payload) continue
              let event: unknown
              try { event = JSON.parse(payload) } catch { continue }
              for await (const output of handleEvent(event, true)) yield output
              if (stopped) break
            }
          }
        } finally {
          reader.releaseLock()
        }
      } else {
        const payloads = parser.feed(await response.text())
        for (const payload of payloads) {
          if (payload === "[DONE]") { streamEnded = true; break }
          let event: unknown
          try { event = JSON.parse(payload) } catch { continue }
          for await (const output of handleEvent(event, true)) yield output
        }
        for (const payload of parser.finish()) {
          let event: unknown
          try { event = JSON.parse(payload) } catch { continue }
          for await (const output of handleEvent(event, true)) yield output
        }
      }
    } else {
      const text = await response.text()
      let event: unknown
      try { event = JSON.parse(text) } catch (error) { throw new Error("Invalid JSON from provider", { cause: error }) }
      for await (const output of handleEvent(event, false)) yield output
    }

    if (!stopped && this.options.format === "compact" && compactBuffer.trim()) {
      const parsed = parseCompactLine(compactBuffer)
      if (parsed.thought) yield { type: "thought", text: parsed.thought }
      if (parsed.action) {
        parsedAny = true
        const actionEvents = emitActions({ actions: [parsed.action], thought })
        for await (const event of actionEvents) yield event
        if (terminalAction(parsed.action)) terminal = parsed.action
      }
    }

    if (!stopped && toolCalls.size > 0) {
      const calls = [...toolCalls.values()].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      const allActions: Action[] = []
      for (const call of calls) {
        let args: unknown
        try { args = JSON.parse(call.function.arguments) } catch (error) {
          throw new Error(`Invalid desktop tool arguments: ${call.function.arguments}`, { cause: error })
        }
        const payload = actionsFromPayload(args)
        thought = payload.thought ?? thought
        message = payload.message ?? message
        allActions.push(...payload.actions)
      }
      const actionEvents = emitActions({ actions: allActions, thought, message })
      for await (const event of actionEvents) yield event
      const sliced = terminalSlice(allActions)
      terminal = sliced.terminal
      parsedAny = true
    }

    const fullContent = contentParts.join("")
    if (!parsedAny && fullContent && !emittedText && !terminal) {
      yield { type: "message", text: fullContent }
    }

    if (this.options.stateful !== false) {
      this.history.push(...(input.history ?? []).filter((item) => !this.history.includes(item)))
      // With latestFrame the current screenshot is re-attached on every turn,
      // so persisting old frames would only waste tokens and mislead the model.
      this.history.push(this.options.latestFrame ? { role: "user", content: input.task } : frameMessage(input.task, frame))
      appendAssistantState(this.history, fullContent, [...toolCalls.values()], terminal ? [terminal] : [])
    }
  }
}

export async function collectGatewayEvents(
  gateway: OpenAICompatGateway,
  input: ChatTurnInput,
): Promise<GatewayEvent[]> {
  const events: GatewayEvent[] = []
  for await (const event of gateway.stream(input)) events.push(event)
  return events
}
