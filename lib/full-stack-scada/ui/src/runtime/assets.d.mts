export interface ScadaResource {
  id: string
  code: string
  name: string
  kind: 'SCREEN' | 'VARIABLE' | 'FUNCTION' | 'DASHBOARD'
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
export function evaluateAssets(assets: ScadaResource[], observations?: Record<string, unknown[]>, now?: number, targets?: string[]): VariableReading[]

export interface ResourcePreview {
  value: number | string | boolean | null
  quality: string
  sampledAt: number
  message?: string
  inputs: VariableReading[]
}
export function previewResource(resource: ScadaResource, args: (number | string | boolean)[], assets: ScadaResource[], observations?: Record<string, unknown[]>, now?: number): ResourcePreview

export interface AssetReferenceAnalysis {
  references: { sourceId: string; targetId: string }[]
  issues: { assetId: string; message: string }[]
}
export function analyzeAssetReferences(assets: ScadaResource[]): AssetReferenceAnalysis
export function traceAssetReferences(analysis: AssetReferenceAnalysis, assetId: string): {
  dependencies: string[]
  dependents: string[]
  indirectDependents: string[]
}
