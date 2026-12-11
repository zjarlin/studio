export interface ParsedRequest {
  path: string
  params: Record<string, unknown>
  data: unknown
}
export function parseRequest(options: { url: string; params?: object; data?: unknown }): ParsedRequest
