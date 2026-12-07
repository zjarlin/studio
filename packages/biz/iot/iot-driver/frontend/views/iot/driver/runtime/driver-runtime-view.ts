/**
 * 驱动运行时矩阵的纯展示规则。
 *
 * 页面只负责渲染与调用服务；筛选、状态文案、能力标签与按钮可用性都在这里，
 * 这样这些规则可以在不启动浏览器的情况下用单测钉住。它们都不产生请求，
 * 也不缓存运行期状态。
 */
import type {
  RuntimeDriverOrigin,
  RuntimeDriverTransport,
  RuntimeDriverVO
} from '../../../../../shared/index.ts'

export type DriverRuntimeOriginFilter = 'all' | RuntimeDriverOrigin
export type DriverRuntimeStatusFilter = 'all' | 'enabled' | 'disabled' | 'invalid'

export interface DriverRuntimeFilters {
  keyword: string
  origin: DriverRuntimeOriginFilter
  status: DriverRuntimeStatusFilter
}

export interface DriverRuntimeStatus {
  label: string
  type: 'success' | 'info' | 'danger'
  /** 悬停说明；状态标签本身只写短词。 */
  detail: string
}

export interface DriverRuntimeSummary {
  builtin: number
  runtime: number
  enabled: number
  invalid: number
}

const TRANSPORT_LABELS: Readonly<Record<RuntimeDriverTransport, string>> = {
  tcp: 'TCP',
  udp: 'UDP',
  serial: '串口'
}

const ORIGIN_LABELS: Readonly<Record<RuntimeDriverOrigin, string>> = {
  builtin: '内置',
  runtime: '运行期'
}

const DIAGNOSTIC_LABELS: Readonly<Record<string, string>> = {
  SYNTAX: '语法错误',
  NO_DEFAULT_EXPORT: '缺少默认导出',
  FACTORY_THREW: '工厂执行失败',
  INVALID_DRIVER: '驱动声明不合法',
  DUPLICATE_PROTOCOL: '协议名重复'
}

/**
 * 一行是否命中筛选。
 *
 * 关键字同时看协议与显示名，因为作者经常记得其中一个而忘了另一个。
 * 空白关键字视为不过滤。
 */
function matchesKeyword(row: RuntimeDriverVO, keyword: string): boolean {
  const query = keyword.trim().toLowerCase()
  if (query === '') {
    return true
  }
  const haystack = `${row.protocol} ${row.name} ${row.descriptor?.protocol ?? ''}`.toLowerCase()
  return haystack.includes(query)
}

function matchesOrigin(row: RuntimeDriverVO, origin: DriverRuntimeOriginFilter): boolean {
  return origin === 'all' || row.origin === origin
}

function matchesStatus(row: RuntimeDriverVO, status: DriverRuntimeStatusFilter): boolean {
  if (status === 'all') {
    return true
  }
  if (status === 'invalid') {
    return row.validationError !== undefined
  }
  if (status === 'enabled') {
    return row.enabled
  }
  return !row.enabled
}

/** 只做客户端筛选：列表是内置与运行期的并集，规模很小，不需要分页请求。 */
export function filterRuntimeDrivers(
  rows: readonly RuntimeDriverVO[],
  filters: DriverRuntimeFilters
): RuntimeDriverVO[] {
  return rows.filter((row) =>
    matchesKeyword(row, filters.keyword) &&
    matchesOrigin(row, filters.origin) &&
    matchesStatus(row, filters.status)
  )
}

/**
 * 行状态。
 *
 * `validationError` 只表示持久化声明无法装载，不是连接健康；矩阵不能把它
 * 升级成「离线」之类的运行状态。启用与停用同理，只描述声明层的意图。
 */
export function driverStatusOf(row: RuntimeDriverVO): DriverRuntimeStatus {
  if (row.validationError !== undefined && row.validationError !== '') {
    return {
      label: '声明异常',
      type: 'danger',
      detail: row.validationError
    }
  }
  if (row.enabled) {
    return {
      label: '已启用',
      type: 'success',
      detail: '采集 worker 启动时会装载这一声明；这不代表设备当前在线'
    }
  }
  return {
    label: '已停用',
    type: 'info',
    detail: '声明已保存，但不会进入采集 worker 的装载集合'
  }
}

export function transportLabelOf(transport: RuntimeDriverTransport | undefined): string {
  return transport === undefined ? '—' : TRANSPORT_LABELS[transport]
}

export function originLabelOf(origin: RuntimeDriverOrigin): string {
  return ORIGIN_LABELS[origin]
}

/** 新诊断码先照实显示，不让共享 union 没跟上时整段标题变空白。 */
export function diagnosticLabelOf(code: string): string {
  const label = DIAGNOSTIC_LABELS[code]
  return label ?? `未知诊断（${code}）`
}

/** 内置行没有源码哈希，显示破折号；运行期行截短，完整值放 tooltip。 */
export function shortHashOf(row: RuntimeDriverVO): string {
  if (row.hash === '') {
    return '—'
  }
  return row.hash.slice(0, 10)
}

/** 内置版本的版本属于库的发布节奏，不在这里伪造成 v0。 */
export function versionLabelOf(row: RuntimeDriverVO): string {
  return row.origin === 'builtin' ? '内置' : `v${row.version}`
}

export function capabilitiesOf(row: RuntimeDriverVO): string[] {
  const capabilities = row.capabilities
  if (capabilities === undefined) {
    return ['—']
  }
  const { read, write, bitRead, bitWrite } = capabilities
  const labels: string[] = []
  if (read) {
    labels.push('读')
  }
  if (write) {
    labels.push('写')
  }
  if (bitRead) {
    labels.push('位读')
  }
  if (bitWrite) {
    labels.push('位写')
  }
  return labels.length === 0 ? ['无声明'] : labels
}

export function parameterCountOf(row: RuntimeDriverVO): number {
  return row.descriptor?.connectionParameters.length ?? 0
}

export function canEnableDriver(row: RuntimeDriverVO): boolean {
  return row.origin === 'runtime' && !row.enabled && row.validationError === undefined
}

export function canDeleteDriver(row: RuntimeDriverVO): boolean {
  return row.origin === 'runtime' && !row.enabled
}

export function summarizeRuntimeDrivers(rows: readonly RuntimeDriverVO[]): DriverRuntimeSummary {
  return {
    builtin: rows.filter((row) => row.origin === 'builtin').length,
    runtime: rows.filter((row) => row.origin === 'runtime').length,
    enabled: rows.filter((row) => row.enabled).length,
    invalid: rows.filter((row) => row.validationError !== undefined).length
  }
}
