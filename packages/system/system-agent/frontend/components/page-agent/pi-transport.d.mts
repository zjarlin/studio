import type { PageAgentAttachment } from '../../../shared/page-agent-attachments'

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

export interface PiToolActivity {
  id: string
  name: string
  args?: unknown
  parentId?: string
}

export interface PiToolResultActivity {
  id: string
  name: string
  isError: boolean
  durationMs?: number
  error?: string
  parentId?: string
}

export interface RunPiAgentOptions {
  apiBase?: string
  runId?: string
  pageKey: string
  model?: string
  agentCode?: string
  prompt: string
  context?: unknown
  messages: { role: 'user' | 'assistant'; content: string; attachments?: PageAgentAttachment[] }[]
  tools: PiToolDescriptor[]
  onToolCall: (call: PiToolCall, signal: AbortSignal) => unknown | Promise<unknown>
  onText?: (delta: string) => void
  onThinking?: (delta: string) => void
  onToolStarted?: (activity: PiToolActivity) => void
  onToolFinished?: (activity: PiToolResultActivity) => void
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
export interface AgentProviderSettings {
  baseUrl: string
  apiKeyConfigured: boolean
  apiKeyMasked: string | null
}
export declare function loadAgentSettings(options: {
  apiBase?: string
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}): Promise<AgentProviderSettings>
export declare function saveAgentSettings(options: {
  apiBase?: string
  baseUrl: string
  apiKey?: string
  headers?: Record<string, string>
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<AgentProviderSettings>

export declare function loadAgentModels(options: {
  apiBase?: string
  headers?: Record<string, string>
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<{ id: string; contextWindow?: number; contextWindowEstimated?: boolean }[]>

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
