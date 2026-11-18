export const DEFAULT_TIMEOUT_MS: number
export interface RuntimeConfigurationFetchResult {
  value: unknown
  ok: boolean
  error?: unknown
  /** 平台包络里的业务码（只有拿到了 JSON 包络时才有）。 */
  code?: number
}
export interface EnvelopeResult {
  ok: boolean
  value?: unknown
  error?: Error
  code?: number
}
export function readEnvelope(body: unknown): EnvelopeResult
export function fetchRuntimeConfiguration(options: {
  url: string
  method?: string
  timeoutMs?: number
  fetcher?: typeof fetch
}): Promise<RuntimeConfigurationFetchResult>
