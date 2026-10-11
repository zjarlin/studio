export interface ScadaResource {
  id: string
  code: string
  name: string
  kind: 'SCREEN' | 'VARIABLE' | 'FUNCTION'
  revision: string
  content: Record<string, unknown>
}
export interface VariableReading {
  id: string
  code: string
  name: string
  value: number | string | boolean | null
  quality: string
  sampledAt: number
  message?: string
}
export function validateResource(resource: ScadaResource, assets?: ScadaResource[]): boolean
export function evaluateAssets(assets: ScadaResource[], observations?: Record<string, unknown[]>, now?: number): VariableReading[]
