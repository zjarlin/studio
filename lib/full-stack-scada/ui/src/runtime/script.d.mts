// 脚本语言（白皮书 §5.7.10）的公开契约。

export interface ScriptParam {
  name: string
  type: string
  optional?: boolean
}

export interface FunctionDefinition {
  category?: string
  params?: ScriptParam[]
  returns?: string
  fn?: (...args: unknown[]) => unknown
  body?: string
}

export const BUILTIN_FUNCTIONS: Record<string, FunctionDefinition>
export const BUILTIN_CONSTANTS: Record<string, unknown>

export interface Token {
  type: 'number' | 'string' | 'keyword' | 'ident' | 'op'
  value: string | number
}

export function tokenize(source: string): Token[]
export function parse(source: string): { type: 'program'; body: unknown[] }

export interface ScriptSandbox {
  variables?: Record<string, unknown>
  objects?: Record<string, unknown>
  functions?: Record<string, FunctionDefinition>
  context?: { permissions?: string[]; user?: string; now?: number }
}

export function run(source: string, sandbox?: ScriptSandbox, options?: { maxSteps?: number }): { variables: Record<string, unknown>; trace: string[] }

export function filterNames(prefix: string, sandbox?: ScriptSandbox): { name: string; kind: string }[]
export function completeMembers(objectName: string, sandbox?: ScriptSandbox): { name: string; kind: string; type: string }[]
export function functionPrototype(name: string, sandbox?: ScriptSandbox): { name: string; category: string; returns: string; params: ScriptParam[] } | null
