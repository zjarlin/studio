/**
 * 设备运行时状态统计：五态归类与批量读取。
 *
 * 旧口径读 `iot_device.device_status`（库里同时存在 `ONLINE` / `on` / `online` /
 * NULL，且采集启停根本不写这一列），所以「在线」既不表示连得上，也不表示采得到。
 * 这里改成装配 + 连接 + 最新快照三层运行时数据：
 *
 * - `state0` 未启用采集：无装配状态 / `enabled=false` / 没配连接；
 * - `state1` 正常：连接 RUNNING 且最新点位无异常；
 * - `state2` 真离线：连接 STALE 或明确的故障态；
 * - `state3` 心跳丢失：连接 WAITING（版本未对齐、从未轮询、next_poll_at 落后）；
 * - `state4` 数据异常：最新快照里有点位 `quality != 'OK'` 或带 error。
 *
 * 判据顺序固定：`state4 > state2 > state3 > state1 > state0`，保证一台设备只落一档，
 * 且 `total = state0 + … + state4`。
 *
 * 判据与 `iot-device` 的 `/assembly/status` 同源但**不 import 那一个包** ——
 * `biz → biz` 依赖方向不允许；两端各自用私有描述符读取，判据逐条对齐。
 */
import type { Db, TableFilter } from '@zjarlin/grm-db/backend'
import {
  OverviewAssemblyState,
  OverviewCollectionState,
  OverviewConnection,
  OverviewDevice,
  OverviewLatest,
  OverviewNode,
  OverviewRelation,
  type DeviceStatusCountView,
  type RuntimeStatusClass,
} from '../model/overview-model.ts'

/** 与 `/assembly/status` 的 STALE 判据一致：超过 2 分钟没轮询算掉线。 */
export const STALE_MILLIS = 120_000

const OFFLINE_STATES: ReadonlySet<string> = new Set([
  'STALE',
  'ERROR',
  'CONNECTION_LOST',
  'TIMEOUT',
  'NO_DATA',
  'INVALID_ADDRESS',
  'DEVICE_ERROR',
  'PROTOCOL_ERROR',
])

/** 概览统计只需要只读分页端口。 */
type StatusDb = Pick<Db, 'pages'>

interface DeviceRow {
  readonly id: unknown
  readonly createTime: unknown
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

/** 一台设备在概览里的运行时摘要。 */
export interface RuntimeDeviceStatus {
  readonly deviceId: string
  readonly nodeId: string | null
  readonly status: RuntimeStatusClass
  readonly enabled: boolean
  readonly revision: string | null
  readonly connectionState: string
  readonly pointCount: number
  readonly abnormalPointCount: number
  readonly lastSampledAt: string | null
  readonly createdAt: string | null
}

/** 一次批量读。空表或空 ids 都返回空数组，不再打 SQL。 */
export async function runtimeStatusesOf(
  db: StatusDb,
  tenantId: number | null,
  deviceIds?: readonly string[],
): Promise<readonly RuntimeDeviceStatus[]> {
  const deviceFilters: TableFilter[] = [{ kind: 'notEquals', property: 'deleted', value: 1 }]
  if (deviceIds !== undefined) {
    deviceFilters.push({ kind: 'oneOf', property: 'id', values: deviceIds })
  } else if (tenantId !== null) {
    deviceFilters.push({ kind: 'equals', property: 'tenantId', value: String(tenantId) })
  }
  const devices = await allRowsOf<DeviceRow>(db, OverviewDevice.name, ['id', 'createTime'], deviceFilters)
  if (devices.length === 0) return []

  const ids = devices.map((row) => String(row.id))
  // 设备行已经按租户筛过；节点只按 sourceId 找对应图身份，不再单独判租户，
  // 否则共享节点（tenant_id IS NULL）会在这一层被误丢。
  const nodes = await allRowsOf<NodeRow>(db, OverviewNode.name, ['id', 'sourceId'], [
    { kind: 'equals', property: 'sourceType', value: 'iot_device' },
    { kind: 'oneOf', property: 'sourceId', values: ids },
  ])
  const nodeByDevice = new Map(nodes.map((row) => [String(row.sourceId), String(row.id)]))
  const nodeIds = [...new Set(nodes.map((row) => String(row.id)))]
  if (nodeIds.length === 0) {
    return devices.map((row) => emptyStatus(String(row.id), textOrNull(row.createTime)))
  }

  const [assemblies, relations, collections, latest] = await Promise.all([
    allRowsOf<AssemblyRow>(db, OverviewAssemblyState.name, ['ownerId', 'revision', 'enabled'], [
      { kind: 'oneOf', property: 'ownerId', values: nodeIds },
    ]),
    allRowsOf<RelationRow>(db, OverviewRelation.name, ['fromNodeId', 'toNodeId'], [
      { kind: 'oneOf', property: 'fromNodeId', values: nodeIds },
      { kind: 'equals', property: 'relation', value: 'USES_CONNECTION' },
    ]),
    allRowsOf<CollectionRow>(db, OverviewCollectionState.name, [
      'deviceNodeId', 'connectionId', 'configurationRevision', 'nextPollAt', 'state',
    ], [{ kind: 'oneOf', property: 'deviceNodeId', values: nodeIds }]),
    allRowsOf<LatestRow>(db, OverviewLatest.name, ['deviceNodeId', 'sampledAt', 'quality', 'error'], [
      { kind: 'oneOf', property: 'deviceNodeId', values: nodeIds },
    ]),
  ])

  const assemblyByNode = new Map(assemblies.map((row) => [String(row.ownerId), row]))
  const connectionIds = [...new Set(relations.map((row) => String(row.toNodeId)))]
  const connections = connectionIds.length === 0
    ? []
    : await allRowsOf<ConnectionRow>(db, OverviewConnection.name, ['id', 'enabled'], [
      { kind: 'oneOf', property: 'id', values: connectionIds },
    ])
  const enabledByConnection = new Map(connections.map((row) => [String(row.id), boolOf(row.enabled)]))
  const collectionByKey = new Map(collections.map((row) => [
    `${String(row.deviceNodeId)}:${String(row.connectionId)}`, row,
  ]))
  const latestByNode = new Map<string, LatestRow[]>()
  for (const row of latest) {
    const key = String(row.deviceNodeId)
    const list = latestByNode.get(key)
    if (list === undefined) latestByNode.set(key, [row])
    else list.push(row)
  }

  const now = Date.now()
  const cutoff = now - STALE_MILLIS
  return devices.map((row) => {
    const deviceId = String(row.id)
    const nodeId = nodeByDevice.get(deviceId) ?? null
    if (nodeId === null) return emptyStatus(deviceId)

    const assembly = assemblyByNode.get(nodeId)
    const enabled = assembly !== undefined && boolOf(assembly.enabled)
    const revision = assembly === undefined ? null : String(assembly.revision ?? '')
    const nodeRelations = relations.filter((item) => String(item.fromNodeId) === nodeId)
    const states = nodeRelations.map((item) => {
      const connectionId = String(item.toNodeId)
      const stored = collectionByKey.get(`${nodeId}:${connectionId}`)
      const collection = stored !== undefined
        && stored.connectionId !== null
        && stored.connectionId !== undefined
        ? stored
        : undefined
      return effectiveStateOf(
        enabled,
        enabledByConnection.get(connectionId) ?? false,
        revision,
        collection,
        cutoff,
      )
    })
    const samples = latestByNode.get(nodeId) ?? []
    const abnormal = samples.filter((sample) => !isHealthy(sample)).length
    const lastSampledAt = samples.reduce<string | null>((latestText, sample) => {
      const value = textOrNull(sample.sampledAt)
      return value !== null && (latestText === null || value > latestText) ? value : latestText
    }, null)
    const connectionState = states.length === 0 ? 'NONE' : aggregateConnectionState(states)

    return {
      deviceId,
      nodeId,
      status: classifyOf(enabled, states, samples.length, abnormal),
      enabled,
      revision,
      connectionState,
      pointCount: samples.length,
      abnormalPointCount: abnormal,
      lastSampledAt,
      createdAt: textOrNull(row.createTime),
    }
  })
}

/** 五态计数；键序与 Kotlin DTO 一致。 */
export async function countRuntimeStatuses(
  db: StatusDb,
  tenantId: number | null,
): Promise<DeviceStatusCountView> {
  const statuses = await runtimeStatusesOf(db, tenantId)
  const counts = { state0: 0, state1: 0, state2: 0, state3: 0, state4: 0 }
  for (const item of statuses) counts[item.status] += 1
  return {
    total: String(statuses.length),
    state0: String(counts.state0),
    state1: String(counts.state1),
    state2: String(counts.state2),
    state3: String(counts.state3),
    state4: String(counts.state4),
  }
}

/** `/assembly/status` 的四级判定：DISABLED → WAITING → STALE → 存储状态。 */
export function effectiveStateOf(
  assemblyEnabled: boolean,
  connectionEnabled: boolean,
  revision: string | null,
  collection: CollectionRow | undefined,
  cutoff: number,
): string {
  if (!assemblyEnabled || !connectionEnabled) return 'DISABLED'
  if (
    collection === undefined
    || String(collection.configurationRevision ?? '') !== (revision ?? '')
  ) return 'WAITING'
  const nextPollAt = epochMillisOf(collection.nextPollAt)
  if (nextPollAt === null || nextPollAt < cutoff) return 'STALE'
  return String(collection.state ?? '')
}

/** 单台设备的五态归类；异常永远优先于连接与数据缺失。 */
export function classifyOf(
  enabled: boolean,
  states: readonly string[],
  pointCount: number,
  abnormalPointCount: number,
): RuntimeStatusClass {
  if (!enabled || states.length === 0) return 'state0'
  if (abnormalPointCount > 0) return 'state4'
  if (states.some((state) => OFFLINE_STATES.has(state))) return 'state2'
  if (states.some((state) => state === 'WAITING' || pointCount === 0)) return 'state3'
  return 'state1'
}

function aggregateConnectionState(states: readonly string[]): string {
  if (states.some((state) => OFFLINE_STATES.has(state))) return 'STALE'
  if (states.includes('WAITING')) return 'WAITING'
  if (states.includes('RUNNING')) return 'RUNNING'
  return states[0] ?? 'NONE'
}

function isHealthy(sample: LatestRow): boolean {
  return sample.quality === 'OK' && textOrNull(sample.error) === null
}

function emptyStatus(deviceId: string, createdAt: string | null = null): RuntimeDeviceStatus {
  return {
    deviceId,
    nodeId: null,
    status: 'state0',
    enabled: false,
    revision: null,
    connectionState: 'NONE',
    pointCount: 0,
    abnormalPointCount: 0,
    lastSampledAt: null,
    createdAt,
  }
}

/** 分页读整张表：判据端口没有聚合/无条件 select，循环取到不足一页为止。 */
export async function allRowsOf<Row>(
  db: Pick<Db, 'pages'>,
  model: string,
  properties: readonly string[],
  filters: readonly TableFilter[],
): Promise<readonly Row[]> {
  const limit = 1000
  const rows: Row[] = []
  for (let offset = 0; ; offset += limit) {
    const page = await db.pages<Row>(model).page({
      properties: [...properties],
      filters: [...filters],
      limit,
      offset,
    })
    rows.push(...page.rows)
    if (page.rows.length < limit) return rows
  }
}

function boolOf(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't' || value === 'true'
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value)
}

function epochMillisOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value).trim()
  if (/^\d+$/.test(text)) return Number(text)
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}
