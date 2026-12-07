/**
 * 随心记工作台的 URL 契约（唯一真源）。
 *
 * 只放**纯函数**：解析查询串、规范化回查询串、把「用户动了一下」翻译成下一次
 * 导航参数。页面只拿结果调 `router.push/replace`，不在模板里拼 URL ——
 * 分享、刷新、前进后退要恢复的是同一份已提交状态，散在模板里的 `?tab=` 是第二份真相。
 *
 * 参数表：
 * | 键 | 含义 | 默认值 | 合法值 |
 * | --- | --- | --- | --- |
 * | `tab` | 当前页签 | `notes` | notes/wiki/graph/sources/credentials/ssh/pending |
 * | `space` | 知识空间 | 第一个可读空间 | 空间 ID |
 * | `q` | 已提交搜索词 | 空 | ≤256 字符 |
 * | `status` | 整理状态筛选 | 空（全部） | pending/processing/complete/failed/conflict/quarantined/recorded |
 * | `offset` | 记录列表游标 | 0 | 0..1000000，按 24 对齐 |
 * | `note` | 记录详情 | 空 | 来源 ID |
 * | `node` | 条目详情 | 空 | 节点 ID |
 *
 * 规范化规则：默认值一律省略；非法值回落默认而不是报错；只动本模块拥有的键，
 * 宿主或别的模块的查询参数原样保留。
 */
import type { SourceStatus } from '@zjarlin/memory-ui/shared'

export const MEMORY_TABS = ['notes', 'wiki', 'graph', 'sources', 'credentials', 'ssh', 'pending'] as const
export type MemoryTab = (typeof MEMORY_TABS)[number]

/** 页签与中文名的对应；页面顶部页签、菜单提示与测试共用一份。 */
export const MEMORY_TAB_LABELS: Readonly<Record<MemoryTab, string>> = {
  notes: '随心记',
  wiki: 'Wiki',
  graph: '图谱',
  sources: '来源',
  credentials: '凭据',
  ssh: 'SSH',
  pending: '待整理',
}

export const PAGE_SIZE = 24
export const MAX_QUERY_LENGTH = 256
export const MAX_OFFSET = 1_000_000

/**
 * 状态下拉可选的键（顺序与旧插件一致）。
 *
 * `unprocessed` **不在**下拉里：它只是「待整理」页把空状态解释成
 * 「pending/processing/failed/conflict/quarantined 的并集」时的内部取值（`effectiveStatus`），
 * 不是用户可选的筛选项。旧插件的下拉同样只有下面这几项 —— 把它放进下拉会让
 * 「待整理」页同时出现两个「所有待整理」。
 */
export const STATUS_FILTERS = ['', 'pending', 'processing', 'complete', 'failed', 'conflict', 'quarantined', 'recorded'] as const

/** 解析期接受的合法值：下拉项 + 内部取值 `unprocessed`（手改 URL 也认）。 */
export const STATUS_VALUES = [...STATUS_FILTERS, 'unprocessed'] as const
export type StatusFilter = (typeof STATUS_VALUES)[number]

export const STATUS_FILTER_LABELS: Readonly<Record<string, string>> = {
  '': '全部状态',
  unprocessed: '所有待整理',
  pending: '待整理',
  processing: '整理中',
  complete: '已整理',
  failed: '整理失败',
  conflict: '待核实',
  quarantined: '保密暂存',
  recorded: '对话记录',
}

export interface MemoryQueryState {
  readonly tab: MemoryTab
  /** 空串表示「用空间列表的第一个」，由页面在空间加载完后补上。 */
  readonly space: string
  readonly q: string
  readonly status: StatusFilter
  readonly offset: number
  readonly note: string
  readonly node: string
}

export const DEFAULT_QUERY: MemoryQueryState = {
  tab: 'notes',
  space: '',
  q: '',
  status: '',
  offset: 0,
  note: '',
  node: '',
}

const TAB_SET: ReadonlySet<string> = new Set(MEMORY_TABS)
const STATUS_SET: ReadonlySet<string> = new Set(STATUS_VALUES)

function textOf(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  // 跑马灯式的超长输入不按 500 处理，截到契约上限；URL 里的人为垃圾同理。
  return [...value.trim()].slice(0, limit).join('')
}

export function isMemoryTab(value: unknown): value is MemoryTab {
  return typeof value === 'string' && TAB_SET.has(value)
}

export function isStatusFilter(value: unknown): value is StatusFilter {
  return typeof value === 'string' && STATUS_SET.has(value)
}

/**
 * 解析任意 `LocationQuery` 形状（vue-router 给的是 `string | string[] | null`）。
 *
 * 重复键按「第一项」处理：契约里这些键都是单值，取第一项比报错更能保持
 * 「复制链接后再粘一次」这类常见误操作的可用性。
 */
export function parseQuery(raw: Record<string, unknown> | URLSearchParams): MemoryQueryState {
  const read = (key: string): unknown => {
    if (raw instanceof URLSearchParams) return raw.get(key) ?? undefined
    const value = raw[key]
    return Array.isArray(value) ? value[0] : value ?? undefined
  }
  const tab = read('tab')
  const status = read('status')
  const offsetRaw = read('offset')
  const offset = typeof offsetRaw === 'string' && /^\d+$/.test(offsetRaw) ? Number(offsetRaw) : 0
  return {
    tab: isMemoryTab(tab) ? tab : DEFAULT_QUERY.tab,
    space: textOf(read('space'), 128),
    q: textOf(read('q'), MAX_QUERY_LENGTH),
    status: isStatusFilter(status) ? status : DEFAULT_QUERY.status,
    offset: Math.min(MAX_OFFSET, Math.floor(Math.max(0, offset) / PAGE_SIZE) * PAGE_SIZE),
    note: textOf(read('note'), 128),
    node: textOf(read('node'), 128),
  }
}

/** 规范化后的查询串；默认值与空值省略，键顺序固定（幂等）。 */
export function serializeQuery(state: MemoryQueryState): Record<string, string> {
  const out: Record<string, string> = {}
  if (state.tab !== DEFAULT_QUERY.tab) out.tab = state.tab
  if (state.space !== '') out.space = state.space
  if (state.q !== '') out.q = state.q
  if (state.status !== '') out.status = state.status
  if (state.offset > 0) out.offset = String(state.offset)
  if (state.note !== '') out.note = state.note
  if (state.node !== '') out.node = state.node
  return out
}

/**
 * 合并下一次导航：保留宿主自己的键，只覆盖/删除本模块拥有的键。
 *
 * 传 `undefined` 表示「删掉这个键」。切页签/改筛选时清空 `offset` 与两个详情，
 * 避免「第 3 页的 csrf」延续到另一个页签。
 */
export function mergeQuery(
  current: Record<string, unknown>,
  next: Partial<Record<'tab' | 'space' | 'q' | 'status' | 'offset' | 'note' | 'node', string | undefined>>,
): Record<string, string | string[]> {
  const merged: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(current)) {
    if (value === null || value === undefined || value === '') continue
    merged[key] = Array.isArray(value) ? value.map(String) : String(value)
  }
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined || value === '') delete merged[key]
    else merged[key] = value
  }
  return merged
}

/** 当前页签「列表类」视图：这些才需要 q/status/分页与轮询。 */
export function isListTab(tab: MemoryTab): boolean {
  return tab === 'notes' || tab === 'sources' || tab === 'pending'
}

/** 待整理页把「空状态」解释成 `unprocessed`；其它页签空状态就是不过滤。 */
export function effectiveStatus(state: MemoryQueryState): StatusFilter {
  if (state.status !== '') return state.status
  return state.tab === 'pending' ? 'unprocessed' : ''
}

/** 状态筛选文案；未知值原样显示（远端新增状态时不至于变空白）。 */
export function statusLabel(status: string): string {
  return STATUS_FILTER_LABELS[status] ?? status
}

/** 状态徽标色：Element Plus 的 `type` 闭集。 */
export function statusTagType(status: SourceStatus | string): 'success' | 'warning' | 'danger' | 'info' | 'primary' {
  switch (status) {
    case 'complete': return 'success'
    case 'pending': return 'primary'
    case 'processing': return 'warning'
    case 'conflict': return 'warning'
    case 'failed': return 'danger'
    case 'recorded': return 'info'
    default: return 'info'
  }
}
