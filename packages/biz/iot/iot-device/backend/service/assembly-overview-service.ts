/**
 * 设备列表页的批量运行时总览。
 *
 * 一页 10 台设备如果逐台调 `/latest` + `/status` 就是 20 个请求；这里按一次传入的
 * 设备 id 批量取六张表，在 JS 里按 nodeId 归并。判据复用 `/assembly/status` 的
 * `effectiveConnectionStateOf`，所以列表上的采集状态与工作台里的状态不会分叉。
 *
 * 租户校验在入口：先按 `tenantId` + `deleted` 把入参 id 筛一遍，再拿到的 nodeId
 * 走 `nodeVisible()`；没通过的设备不出现在结果里，也不回错误（列表页只显示自己可见的行）。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type FieldFilter, type TableFilter } from '@zjarlin/tgm-ext/backend'
import type { AssemblyOverviewView } from '../../shared/assembly.ts'
import { DeviceListAlarm } from '../model/overview-alarm.ts'
import { nodeVisible } from './graph-visibility.ts'
import {
  boolOf,
  effectiveConnectionStateOf,
  STALE_MILLIS,
  worstOf,
} from './connection-state.ts'

const DEVICE = 'IotDevice'
const NODE = 'IotNode'
const STATE = 'IotAssemblyState'
const RELATION = 'BaseNodeRelation'
const CONNECTION = 'IotConnection'
const COLLECTION_STATE = 'IotConnectionCollectionState'
const LATEST = 'IotAggregateLatest'
const ALARM = DeviceListAlarm.name

const USES_CONNECTION = 'USES_CONNECTION'
/** 活跃告警判据：与概览统计、通知服务一致，RECOVERED 不算。 */
const ACTIVE_ALARM_STATUSES: readonly string[] = ['ACTIVE', 'ACKNOWLEDGED']

interface DeviceRow {
  readonly id: unknown
}

interface NodeRow {
  readonly id: unknown
  readonly sourceId: unknown
}

interface AssemblyRow {
  readonly ownerId: unknown
  readonly revision: unknown
  readonly enabled: unknown
}

interface RelationRow {
  readonly fromNodeId: unknown
  readonly toNodeId: unknown
}

interface ConnectionRow {
  readonly id: unknown
  readonly enabled: unknown
}

interface CollectionRow {
  readonly deviceNodeId: unknown
  readonly connectionId: unknown
  readonly configurationRevision: unknown
  readonly nextPollAt: unknown
  readonly state: unknown
}

interface LatestRow {
  readonly deviceNodeId: unknown
  readonly sampledAt: unknown
  readonly quality: unknown
  readonly error: unknown
}

interface AlarmRow {
  readonly deviceId: unknown
  readonly alarmLevel: unknown
}

@Single()
export class AssemblyOverviewService {
  private readonly db: Pick<Db, 'queries' | 'pages'>

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = connection
  }

  async overview(
    ids: readonly string[],
    tenantId: number | string | null,
  ): Promise<readonly AssemblyOverviewView[]> {
    if (ids.length === 0) return []
    const deviceFilters: FieldFilter[] = [
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'oneOf', property: 'id', value: [...ids] },
    ]
    if (tenantId !== null) {
      deviceFilters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
    }
    const devices = await this.rowsOf<DeviceRow>(DEVICE, ['id'], { filters: deviceFilters })
    if (devices.length === 0) return []

    const visibleIds = devices.map((row) => String(row.id))
    const nodes = await this.rowsOf<NodeRow>(NODE, ['id', 'sourceId'], {
      filters: [
        { kind: 'equals', property: 'sourceType', value: 'iot_device' },
        { kind: 'oneOf', property: 'sourceId', value: visibleIds },
      ],
      where: nodeVisible(tenantId),
    })
    const nodeByDevice = new Map(nodes.map((row) => [String(row.sourceId), String(row.id)]))
    const nodeIds = [...new Set(nodes.map((row) => String(row.id)))]
    if (nodeIds.length === 0) return visibleIds.map(emptyView)

    // 告警表只登记了描述符（不是 defineEntity 模型），必须走 db.pages() 端口；
    // 它的 TableFilter.oneOf 字段是 values（复数），与上面 db.queries() 的 FieldFilter.value 不同。
    const alarmFilters: TableFilter[] = [
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'oneOf', property: 'alarmStatus', values: [...ACTIVE_ALARM_STATUSES] },
      { kind: 'oneOf', property: 'deviceId', values: visibleIds },
    ]
    if (tenantId !== null) {
      alarmFilters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
    }
    const [assemblies, relations, collections, latest, alarms] = await Promise.all([
      this.rowsOf<AssemblyRow>(STATE, ['ownerId', 'revision', 'enabled'], {
        filters: [{ kind: 'oneOf', property: 'ownerId', value: nodeIds }],
      }),
      this.rowsOf<RelationRow>(RELATION, ['fromNodeId', 'toNodeId'], {
        filters: [
          { kind: 'oneOf', property: 'fromNodeId', value: nodeIds },
          { kind: 'equals', property: 'relation', value: USES_CONNECTION },
        ],
      }),
      this.rowsOf<CollectionRow>(COLLECTION_STATE, [
        'deviceNodeId', 'connectionId', 'configurationRevision', 'nextPollAt', 'state',
      ], { filters: [{ kind: 'oneOf', property: 'deviceNodeId', value: nodeIds }] }),
      this.rowsOf<LatestRow>(LATEST, ['deviceNodeId', 'sampledAt', 'quality', 'error'], {
        filters: [{ kind: 'oneOf', property: 'deviceNodeId', value: nodeIds }],
      }),
      this.alarmRowsOf(alarmFilters),
    ])

    const connectionIds = [...new Set(relations.map((row) => String(row.toNodeId)))]
    const connections = connectionIds.length === 0
      ? []
      : await this.rowsOf<ConnectionRow>(CONNECTION, ['id', 'enabled'], {
        filters: [{ kind: 'oneOf', property: 'id', value: connectionIds }],
      })
    const enabledByConnection = new Map(connections.map((row) => [String(row.id), boolOf(row.enabled)]))
    const assemblyByNode = new Map(assemblies.map((row) => [String(row.ownerId), row]))
    const collectionByKey = new Map(collections.map((row) => [
      `${String(row.deviceNodeId)}:${String(row.connectionId)}`, row,
    ]))
    const samplesByNode = new Map<string, LatestRow[]>()
    for (const row of latest) {
      const key = String(row.deviceNodeId)
      const list = samplesByNode.get(key)
      if (list === undefined) samplesByNode.set(key, [row])
      else list.push(row)
    }

    interface AlarmBucket {
      total: number
      level: string | null
      readonly byLevel: Map<string, number>
    }
    const alarmsByDevice = new Map<string, AlarmBucket>()
    for (const row of alarms) {
      const deviceId = textOrNull(row.deviceId)
      if (deviceId === null) continue
      const current = alarmsByDevice.get(deviceId)
        ?? { total: 0, level: null, byLevel: new Map<string, number>() }
      const level = normalizeAlarmLevel(row.alarmLevel)
      current.total += 1
      current.byLevel.set(level, (current.byLevel.get(level) ?? 0) + 1)
      if (current.level === null || levelRank(level) > levelRank(current.level)) current.level = level
      alarmsByDevice.set(deviceId, current)
    }

    const cutoff = Date.now() - STALE_MILLIS
    return visibleIds.map((deviceId) => {
      const nodeId = nodeByDevice.get(deviceId)
      if (nodeId === undefined) return emptyView(deviceId)
      const assembly = assemblyByNode.get(nodeId)
      const enabled = assembly !== undefined && boolOf(assembly.enabled)
      const revision = assembly === undefined ? '' : String(assembly.revision ?? '')
      const states = relations
        .filter((row) => String(row.fromNodeId) === nodeId)
        .map((row) => {
          const connectionId = String(row.toNodeId)
          const stored = collectionByKey.get(`${nodeId}:${connectionId}`)
          const collection = stored !== undefined
            && stored.connectionId !== null
            && stored.connectionId !== undefined
            ? stored
            : undefined
          return effectiveConnectionStateOf(
            enabled,
            enabledByConnection.get(connectionId) ?? false,
            revision,
            collection,
            cutoff,
          )
        })
      const samples = samplesByNode.get(nodeId) ?? []
      const abnormal = samples.filter((row) => row.quality !== 'OK' || textOrNull(row.error) !== null).length
      const lastSampledAt = samples.reduce<string | null>((result, row) => {
        const value = textOrNull(row.sampledAt)
        return value !== null && (result === null || value > result) ? value : result
      }, null)
      const bucket = alarmsByDevice.get(deviceId)
      const alarmLevels = bucket
        ? [...bucket.byLevel.entries()]
          .map(([level, count]) => ({ level, count }))
          .sort((a, b) => levelRank(b.level) - levelRank(a.level))
        : []
      return {
        deviceId,
        enabled,
        revision: assembly === undefined ? null : revision,
        connectionState: worstOf(states),
        lastSampledAt,
        pointCount: samples.length,
        abnormalPointCount: abnormal,
        activeAlarmCount: bucket?.total ?? 0,
        alarmLevel: bucket?.level ?? null,
        alarmLevels,
      }
    })
  }

  private async rowsOf<Row>(
    model: string,
    properties: readonly string[],
    options: { readonly filters?: readonly FieldFilter[]; readonly where?: ReturnType<typeof nodeVisible> },
  ): Promise<readonly Row[]> {
    return await this.db.queries<Row>(model, properties).list(options)
  }

  /** 告警表只有描述符，走 db.pages()；一页设备最多几百条活跃告警，单页 1000 足够。 */
  private async alarmRowsOf(filters: readonly TableFilter[]): Promise<readonly AlarmRow[]> {
    const page = await this.db.pages<AlarmRow>(ALARM).page({
      properties: ['deviceId', 'alarmLevel'],
      filters: [...filters],
      limit: 1000,
      offset: 0,
    })
    return page.rows
  }
}

function emptyView(deviceId: string): AssemblyOverviewView {
  return {
    deviceId,
    enabled: false,
    revision: null,
    connectionState: 'NONE',
    lastSampledAt: null,
    pointCount: 0,
    abnormalPointCount: 0,
    activeAlarmCount: 0,
    alarmLevel: null,
    alarmLevels: [],
  }
}

/** 告警级别归一：与 `iot-alert` 的 `normalizeAlertLevel` 同口径（1/3/5 = INFO/WARN/ERROR）。 */
function normalizeAlarmLevel(level: unknown): string {
  if (level === 1 || level === 3 || level === 5) return String(level)
  const key = String(level ?? '').toUpperCase()
  if (key === '1' || key === 'INFO' || key === 'NORMAL') return '1'
  if (['3', 'WARN', 'WARNING', 'ALARM', 'HI', 'LO'].includes(key)) return '3'
  if (['5', 'ERROR', 'SERIOUS', 'CRITICAL', 'FATAL', 'HIHI', 'LOLO'].includes(key)) return '5'
  return '1'
}

/** 级别越大越严重：1 < 3 < 5。 */
function levelRank(level: string): number {
  return level === '5' ? 3 : level === '3' ? 2 : 1
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value)
}
