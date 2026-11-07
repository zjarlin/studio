export interface FbdBlockDefinition {
  label: string
  category: string
  inputs: string[]
  outputs: string[]
  stateful?: boolean
  custom?: boolean
  body?: (args: Record<string, unknown>, state: Record<string, unknown>) => Record<string, unknown>
}

export interface FbdBlock {
  id: string
  type: string
  /** 引脚 -> 源引用：'#tag' 外部变量、'=常量' 字面量、'blockId.port' 上游输出。 */
  inputs: Record<string, string>
}

export interface FbdSheet {
  blocks: FbdBlock[]
}

export type FbdSource =
  | { kind: 'tag'; tag: string }
  | { kind: 'constant'; value: unknown }
  | { kind: 'block'; block: string; port: string }

export interface SfcStep {
  id: string
  name?: string
  type?: 'INITIAL' | 'NORMAL'
  /** 停留超时（毫秒）；超时产生告警。 */
  timeoutMillis?: number
  actions?: Record<string, unknown>[]
}

export interface SfcTransition {
  id: string
  from: string
  to?: string | null
  condition: string
  branchId?: string
  branchType?: 'SELECT' | 'PARALLEL'
  priority?: number
}

export interface SfcChart {
  steps: SfcStep[]
  transitions: SfcTransition[]
}

export interface SfcState {
  active: string[]
  since: Record<string, number>
  alarms: Record<string, boolean>
}

export const FBD_CATEGORIES: { value: string; label: string }[]
export const FBD_BLOCKS: Record<string, FbdBlockDefinition>
export const SFC_STEP_TYPES: { INITIAL: 'INITIAL'; NORMAL: 'NORMAL' }
export const SFC_BRANCH_TYPES: { SELECT: 'SELECT'; PARALLEL: 'PARALLEL' }

export function defineBlock(
  name: string,
  definition: Partial<FbdBlockDefinition>,
  registry?: Record<string, FbdBlockDefinition>
): FbdBlockDefinition
export function parseSource(reference: string): FbdSource | null
export function validateFbd(sheet: FbdSheet, registry?: Record<string, FbdBlockDefinition>): string[]
export function fbdOrder(sheet: FbdSheet, registry?: Record<string, FbdBlockDefinition>): string[]
export function evaluateFbd(
  sheet: FbdSheet,
  tags?: Record<string, unknown>,
  options?: { registry?: Record<string, FbdBlockDefinition>; now?: number; state?: Record<string, Record<string, unknown>> }
): {
  outputs: Record<string, Record<string, unknown>>
  state: Record<string, Record<string, unknown>>
}

export function validateSfc(chart: SfcChart): string[]
export function evaluateCondition(expression: string, tags?: Record<string, unknown>): boolean
export function advanceSfc(
  chart: SfcChart,
  options?: {
    tags?: Record<string, unknown>
    now?: number
    state?: SfcState
    active?: string[]
    singleStep?: boolean
    maxSteps?: number
  }
): SfcState & {
  fired: { id: string; from: string; to: string | null; condition: string }[]
  actions: Record<string, unknown>[]
  alarmsRaised: { step: string; name: string; kind: string; timeoutMillis: number }[]
}
