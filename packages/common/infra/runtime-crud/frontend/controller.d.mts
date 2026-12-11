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
  /** 页面级动态条件（例如用户页的 `{ deptId }`）；只影响列表，不进入新增体。 */
  extra: Row
  /** 查询栏逐字输入的条件；导出端点用它，而不是翻译后的 `search`。 */
  rawSearch: Row
  /** 「只看这一行」的主键等值条件（左树搜索命中某一条子项时用）；不进新增体。 */
  pick: Row
}
export function cleanRow<T>(value: T): T
export function initialState(): State
/**
 * 资源定义里 `option.defaultSort` 是后端口径 `{prop, order:'asc'|'desc'}`，而 Avue 透传给
 * Element Plus 的 `default-sort` 只认 `ascending` / `descending`。无法转换时返回 `undefined`。
 */
export function avueDefaultSortOf(metadata: Metadata | null | undefined): { prop: string; order: 'ascending' | 'descending' } | undefined
/**
 * 把 `storage.type === 'long'` 的列字典值归一化成字符串：后端 bigint 以字符串回传，
 * 不归一化时 Avue 的选择框会显示成原始数字。不修改传入对象，返回新的 option。
 */
export function avueLongDictionaries(option: Record<string, unknown> | undefined): Record<string, unknown> | undefined
export function createController(service: import('../shared/index.ts').RuntimeCrudService, state: State, messages: Record<string, string>, options?: { pageSize?: number; initialExtra?: () => Row }): {
  select(code: string): Promise<void>; load(): Promise<void>; dispose(): void
  /** 设置左树选中的范围；`{}` = 不按上级过滤。切换后回到第一页，并松开「只看这一行」。 */
  setBase(scope: Row): Promise<void>
  /** 设置页面级条件（只进列表查询，不进新增体）；`{}` = 取消。 */
  setExtra(filter: Row): Promise<void>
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
/** 扁平行按 `parentKey` 折成 Avue 树表要的 children 结构；不修改入参。 */
export function treeRowsOf(rows: readonly Row[] | null | undefined, parentKey?: string, rowKey?: string): Row[]
/** 提交前清掉新增时的空主键、空创建/更新时间与空 `xxxId` 引用；文本空串保留。 */
export function writeValuesOf(metadata: Metadata | null | undefined, action: 'create' | 'update' | 'delete', data: Row | null | undefined): Row
