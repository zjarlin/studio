export type VisibleOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'truthy' | 'falsy'
export interface VisibleWhen {
  key: string
  operator: VisibleOperator
  value?: boolean | number | string | null
}
export type RuntimeStateValues = Record<string, boolean | number | string | null>
export interface RuntimeState {
  get(): RuntimeStateValues
  set(key: string, value: boolean | number | string | null): boolean
  toggle(key: string): boolean
  merge(patch: RuntimeStateValues): boolean
  clear(): void
  subscribe(listener: (values: RuntimeStateValues) => void): () => void
}
export function normalizeVisibleWhen(value: unknown): VisibleWhen | undefined
export function matchesVisibleWhen(
  condition: VisibleWhen | undefined,
  state: RuntimeStateValues
): boolean
export function createRuntimeState(): RuntimeState
