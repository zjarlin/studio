/**
 * 连接采集状态的四级判定，供 `/assembly/status` 与设备列表批量总览共用。
 *
 * 判据逐条对齐 Kotlin 原 SQL 的 `CASE`：DISABLED → WAITING → STALE → 存储状态。
 * 单独成文件是为了让「两个端点各自抄一遍 CASE」这件事不再发生 —— 抄错的症状是
 * 列表页显示正常、点进去状态页却说离线，而两边看起来都「有判据」。
 */

/** 超过 2 分钟没轮询算掉线。 */
export const STALE_MILLIS = 120_000

/** 批量总览与状态查询共用的最小行形状。 */
export interface CollectionStateLike {
  readonly configurationRevision?: unknown
  readonly nextPollAt?: unknown
  readonly state?: unknown
}

export function boolOf(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

export function epochMillisOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  const text = String(value).trim()
  if (/^\d+$/.test(text)) return Number(text)
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}

export function effectiveConnectionStateOf(
  assemblyEnabled: boolean,
  connectionEnabled: boolean,
  revision: string,
  collection: CollectionStateLike | undefined,
  cutoff: number,
): string {
  if (!assemblyEnabled || !connectionEnabled) return 'DISABLED'
  if (
    collection === undefined
    || String(collection.configurationRevision ?? '') !== revision
  ) return 'WAITING'
  const nextPollAt = epochMillisOf(collection.nextPollAt)
  if (nextPollAt === null || nextPollAt < cutoff) return 'STALE'
  return String(collection.state ?? '')
}

/**
 * 采集连接状态 → `iot_device.device_status` 的四个冻结枚举值。
 *
 * `device_status` 是下拉筛选、列表列、首页四态统计与规则事实共用的设备级连接状态，
 * 但 TS 侧一直没有生产者（真库里全是 NULL）。这里把它接成采集运行时的**写侧镜像**：
 * 采集每提交一批就按当次判定写回，于是「筛什么」与「列显示什么」终于同源。
 *
 * 映射判据与 {@link effectiveConnectionStateOf} 的状态全集对齐：
 * - RUNNING → ONLINE：全部点位健康；
 * - DEGRADED / ERROR / NO_DATA / PLC_* 等 → DATA_ABNORMAL：连上了但数据有问题；
 * - STALE / CONNECTION_LOST / TIMEOUT → HEARTBEAT_LOST：连上过但心跳断了（假在线）；
 * - CONNECT_FAILED / 未启用 / 等待配置 / 未知 → OFFLINE：连接根本没建立起来（真离线）。
 *
 * 字典 `iot_device_work_status` 把 OFFLINE 定义为「真离线」、HEARTBEAT_LOST 定义为
 * 「心跳超时假在线」。CONNECT_FAILED 是现场连接建立失败，设备从来没连上过，
 * 属于真离线；把它算成心跳丢失会让「连不上」和「连上后断了」在列表与统计里
 * 混成一类。
 *
 * 不把 DISABLED 写成 HEARTBEAT_LOST：那是「没启用」，不是「掉了」。
 */
export function deviceStatusOf(state: string): string {
  switch (state) {
    case 'RUNNING': return 'ONLINE'
    case 'STALE':
    case 'CONNECTION_LOST':
    case 'TIMEOUT': return 'HEARTBEAT_LOST'
    case 'DEGRADED':
    case 'NO_DATA':
    case 'ERROR':
    case 'PLC_INIT_FAILED':
    case 'PLC_NO_DATA':
    case 'PLC_READ_FAILED':
    case 'INVALID_ADDRESS':
    case 'DEVICE_ERROR':
    case 'PROTOCOL_ERROR': return 'DATA_ABNORMAL'
    case 'CONNECT_FAILED':
    case 'DISABLED':
    case 'WAITING':
    case 'NONE':
    default: return 'OFFLINE'
  }
}

/**
 * 一台设备的多个连接 → 一个设备级连接状态（取「最差」）。
 *
 * 判据从 `/assembly/status` 的批量总览里搬上来，供总览与 device_status 写侧共用 ——
 * 抄成两份的代价是列表页看起来正常、点进状态页却说离线，两边还都「有判据」。
 * 语义：连接建立失败（真离线）> 故障类（掉线/数据错误，假在线）> 等待配置 >
 * 至少一条健康 > 没有连接。
 *
 * 输出仍是连接状态域（RUNNING / WAITING / STALE / ...），要落成四态需再过
 * {@link deviceStatusOf}，那个函数的 switch 已经覆盖这里的整个输出域。
 *
 * CONNECT_FAILED 必须**保留原值**返回，而不是像其它故障那样折叠成 STALE：
 * 一旦折叠，下游的 deviceStatusOf 会把它翻回 HEARTBEAT_LOST，白改。
 */
export function worstOf(states: readonly string[]): string {
  if (states.length === 0) return 'NONE'
  if (states.includes('CONNECT_FAILED')) return 'CONNECT_FAILED'
  if (states.some((state) => [
    'STALE', 'ERROR', 'CONNECTION_LOST', 'TIMEOUT', 'NO_DATA', 'INVALID_ADDRESS', 'DEVICE_ERROR', 'PROTOCOL_ERROR',
  ].includes(state))) return 'STALE'
  if (states.includes('WAITING')) return 'WAITING'
  if (states.includes('RUNNING')) return 'RUNNING'
  return states[0] ?? 'NONE'
}
