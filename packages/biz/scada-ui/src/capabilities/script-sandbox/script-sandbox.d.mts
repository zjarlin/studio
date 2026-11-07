import type { ScadaResource, VariableReading } from '../../workspace/desktop'

export interface ScriptFunctionDefinition {
  category?: string
  // 与 studio 的 FunctionDefinition 形状一致：type 必填，未声明契约的参数填 any。
  params?: { name: string; type: string; optional?: boolean }[]
  returns?: string
  body?: string
}

export interface ScriptSandboxLike {
  objects: Record<string, Record<string, unknown>>
  functions: Record<string, ScriptFunctionDefinition>
  context: { permissions: string[]; user: string; now?: number }
}

export function assetObjects(assets: ScadaResource[], readings?: VariableReading[]): Record<string, Record<string, unknown>>
export function assetFunctions(assets: ScadaResource[]): Record<string, ScriptFunctionDefinition>
export function buildSandbox(
  assets: ScadaResource[],
  readings: VariableReading[] | undefined,
  options?: { permissions?: string[]; user?: string; now?: number }
): ScriptSandboxLike
export function completions(
  prefix: unknown,
  sandbox: ScriptSandboxLike
): { name: string; kind: string; signature?: string }[]
export function signatureOf(name: string, definition: ScriptFunctionDefinition): string
