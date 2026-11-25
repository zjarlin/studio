export type VisibleOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'truthy' | 'falsy'
/** 取值来源：画面状态总线（缺省）或运行态表单值。 */
export type VisibleSource = 'state' | 'form'
/** 键是否满足某个来源的写法（state 键 / `<图元 id>#<字段名>`）。 */
export function isVisibleKey(source: VisibleSource, key: unknown): boolean
/** 表单来源的键前缀 `<图元 id>#`；id 不合法时退回 `form#`。 */
export function formKeyPrefix(nodeId: unknown): string
export interface VisibleWhen {
  /** 缺省 `state`；写 `form` 时 `key` 必须是 `<图元 id>#<字段名>`。 */
  source?: VisibleSource
  key: string
  operator: VisibleOperator
  value?: boolean | number | string | null
}
export type RuntimeStateValues = Record<string, boolean | number | string | null>
/**
 * 运行态表单快照：两种写法都接受。
 *
 * - `{ form1: { status: 'ONLINE' } }` 直接给值表；
 * - `{ form1: { values: { status: 'ONLINE' }, errors: [], dirty: true } }` 给表单条目。
 */
export type FormValuesByNode = Record<string, Record<string, unknown> | FormEntry>
/** 单个表单图元的运行态条目：值、校验文案、是否被改过与写入修订号。 */
export interface FormEntry {
  values: Record<string, unknown>
  errors: string[]
  dirty: boolean
  revision: number
}
export type FormSnapshot = Record<string, FormEntry>
export interface FormStore {
  get(): FormSnapshot
  setField(nodeId: string, field: string, value: unknown): boolean
  merge(nodeId: string, patch: Record<string, unknown>): boolean
  setErrors(nodeId: string, errors: string[]): boolean
  reset(nodeId: string): boolean
  clear(): void
  subscribe(listener: (snapshot: FormSnapshot) => void): () => void
}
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
  state: RuntimeStateValues,
  forms?: FormValuesByNode
): boolean
export function createRuntimeState(): RuntimeState
export function createFormStore(): FormStore
