export function validateHostPath(url: string): string
export function validateApiVariables(value: unknown): Record<string, unknown>
export function hostApiRequest(content: Record<string, unknown>, variables?: Record<string, unknown>): {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head'
  url: string
  params?: Record<string, unknown>
  data?: unknown
}
