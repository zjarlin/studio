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
  /** 「只看这一行」的主键等值条件（左树搜索命中某一条子项时用）；不进新增体。 */
  pick: Row
}
export function cleanRow<T>(value: T): T
export function initialState(): State
export function createController(service: import('../shared/index.ts').RuntimeCrudService, state: State, messages: Record<string, string>): {
  select(code: string): Promise<void>; load(): Promise<void>; dispose(): void
  /** 设置左树选中的范围；`{}` = 不按上级过滤。切换后回到第一页，并松开「只看这一行」。 */
  setBase(scope: Row): Promise<void>
  /** 只把右表缩到某一行（左树搜索命中子项）；`{}` = 松开。 */
  pick(value: Row): Promise<void>
  /** 一次请求同时设定范围与「只看这一行」（点子项：两次分开调会让列表闪一屏）。 */
  focus(scope: Row, value: Row): Promise<void>
  save(row: Row, done?: () => void, stop?: () => void): Promise<void>
  update(row: Row, index: number, done?: () => void, stop?: () => void): Promise<void>
  remove(row: Row, index?: number, done?: () => void): Promise<void>
  search(value: Row, done?: () => void): Promise<void>; reset(): Promise<void>
  sort(value: { prop: string; order: string | null }): Promise<void>
  current(page: number): Promise<void>; size(size: number): Promise<void>
}
