export interface PiToolDescriptor {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface PiToolCall {
  id: string
  name: string
  arguments: unknown
}

export interface RunPiAgentOptions {
  apiBase?: string
  runId?: string
  pageKey: string
  model?: string
  agentCode?: string
  prompt: string
  context?: unknown
  messages: { role: 'user' | 'assistant'; content: string }[]
  tools: PiToolDescriptor[]
  onToolCall: (call: PiToolCall, signal: AbortSignal) => unknown | Promise<unknown>
  onText?: (delta: string) => void
  signal?: AbortSignal
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}

export declare function piEndpoints(apiBase?: string): { chat: string; toolResult: string }
export declare function newRunId(): string
export declare function runPiAgent(options: RunPiAgentOptions): Promise<string>

export interface PagePrompt {
  pageKey: string
  prompt: string
  modelCode: string
}
export declare function pagePromptEndpoint(apiBase?: string): string
export declare function loadPagePrompt(options: {
  apiBase?: string
  pageKey: string
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}): Promise<PagePrompt>
export declare function savePagePrompt(options: {
  apiBase?: string
  pageKey: string
  prompt: string
  modelCode?: string
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}): Promise<PagePrompt>
