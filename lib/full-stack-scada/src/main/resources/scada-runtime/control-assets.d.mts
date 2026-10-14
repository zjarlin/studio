export interface ControlBlockDeclaration {
  name: string
  inputs: string[]
  outputs: string[]
  algorithm: string
}
export function controlBlockRegistry(definitions?: ControlBlockDeclaration[]): Record<string, {
  label: string
  category: string
  inputs: string[]
  outputs: string[]
  custom?: boolean
  body?: (args: Record<string, unknown>, state: Record<string, unknown>) => Record<string, unknown>
}>
export function validateControlDocument(content: unknown): true
