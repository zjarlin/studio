export type Row = Record<string, unknown>
export interface Metadata {
  code: string
  menu?: Record<string, unknown>
  option: Record<string, unknown>
  metadataEditable?: boolean
  permissions: { read: boolean; create: boolean; update: boolean; delete: boolean }
}
export interface State {
  code: string; metadata: Metadata | null; rows: Row[]; loading: boolean; error: string
  page: { currentPage: number; pageSize: number; total: number }; search: Row; sort: Row
  /** 元数据 `option.base` 的静态过滤（例如 `{ deleted: 0 }`）。 */
  base: Row
  /** 页面运行期给的动态过滤（左树选中的上级，例如 `{ dictType: 'common_status' }`）。 */
  scope: Row
}
export function cleanRow<T>(value: T): T
export function initialState(): State
export function createController(service: import('../shared/index.ts').RuntimeCrudService, state: State, messages: Record<string, string>): {
  select(code: string): Promise<void>; load(): Promise<void>; dispose(): void
  /** 设置左树选中的范围；`{}` = 不按上级过滤。切换后回到第一页。 */
  setBase(scope: Row): Promise<void>
  save(row: Row, done?: () => void, stop?: () => void): Promise<void>
  update(row: Row, index: number, done?: () => void, stop?: () => void): Promise<void>
  remove(row: Row, index?: number, done?: () => void): Promise<void>
  search(value: Row, done?: () => void): Promise<void>; reset(): Promise<void>
  sort(value: { prop: string; order: string | null }): Promise<void>
  current(page: number): Promise<void>; size(size: number): Promise<void>
}
