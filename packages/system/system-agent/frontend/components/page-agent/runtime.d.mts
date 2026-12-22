import type { PageAgentOptions, PageAgentTool } from './registry'
export function pageAgentSessionKey(pageKey: string, target?: PageAgentOptions): string
export function pageAgentTools(target?: PageAgentOptions): PageAgentTool[]
export function pageAgentSuggestions(target?: PageAgentOptions, limit?: number): string[]
export function createRegistry(onChange?: () => void): {
  current(): PageAgentOptions | undefined
  register(value: PageAgentOptions): () => void
}
export function endpoint(baseUrl: string, protocol: string): string
export function runAgent(options: {
  config: { baseUrl: string; apiKey: string; model: string; protocol: string }
  history: { role: string; content: string; images?: { mimeType: string; dataUrl: string }[] }[]
  getInstructions: () => string
  tools: PageAgentTool[]
  signal: AbortSignal
  isCurrent: () => boolean
  fetchImpl?: typeof fetch
  onText?: (text: string) => void
  maxRounds?: number
}): Promise<string>
