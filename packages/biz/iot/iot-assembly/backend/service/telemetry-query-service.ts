/**
 * 装配运行时的五条只读查询：`latest` / `status` / `history-page` / `events` /
 * `operations`，对应 Kotlin `TelemetryQueries` + `OperationStore.history()`。
 *
 * 入口统一走 `AssemblyViewService.ownerNodeId()`（资产存在性 + 归档 + 租户），
 * 所以这里只处理「拿到 nodeId 之后」的时序与状态查询。
 *
 * 跨方言要点：
 *
 * - PG 的 `sampled_at` 等是 `timestamptz`，`pg` 交 `Date`；sql.js 写的是整数
 *   毫秒，`getRawMany()` 交 number。读侧统一经 {@link isoText} 转 ISO 字符串，
 *   前端 `new Date(value)` 两种方言都能解析。
 * - `value` / `raw_value` / `data` / `input` / `result` 在 PG 是 JSONB、sql.js
 *   是 TEXT；读侧显式 `CAST(... AS TEXT)` 后由 {@link jsonValue} 还原对象。
 * - 所有编号列 `CAST(... AS TEXT)`，避免 19 位雪花号在 sql.js 被舍成 double。
 * - 时间比较参数按方言给：PG 用 ISO 字符串（`timestamptz` 能直接比），
 *   sql.js 用整数毫秒（与 Kotlin sqlite-jdbc 写入的 `Timestamp` 同口径）。
 */
import { inject, resolveService, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import { platformError } from '@zjarlin/platform-http/shared'
import type { LegacyQueryBuilder as SelectQueryBuilder, ObjectLiteral } from '@zjarlin/ts-grm-ext'
import type {
  AssemblyEventView,
  AssemblyHistoryPage,
  ConnectionStatusView,
  Observation,
  OperationRecord,
  PropertySample,
  PropertyConfiguration,
  AssemblyView,
} from '../../shared/index.ts'
import type { AssemblyDbConnection } from './assembly-view-service.ts'
import { AssemblyViewService } from './assembly-view-service.ts'

/**
 * 设备同步试读端口。
 *
 * 采集 worker 持有真实的 PLC / MQTT 会话，但它的实现依赖 `node:net` / 串口，
 * 不能从浏览器安全入口导出。因此这里只声明端口：HTTP 侧持有类型、worker 侧
 * 在进程启动时注入实现，浏览器进程内后端形态没有 worker 时退化为读采样快照。
 */
export interface DevicePreview {
  /** 真读一组点位；返回样本按入参 points 顺序，每条都带 key。 */
  read(view: AssemblyView, points: readonly PropertyConfiguration[]): Promise<readonly PropertySample[]>
}

/**
 * `DevicePreview` 的 DI token。
 *
 * 它**必须**在调用期解析（`resolveService`），不能做构造注入 —— 这是宿主真实
 * 绑定顺序决定的：`GRM_DB` 先绑，采集 worker 的预览端口只有「同进程跑 worker」
 * 的形态才后绑。用 `@inject` 会让 `getAll(ApiController)` 在预览端口缺席时整体
 * 抛出（整站 404）；用 `@optionalInject` 会被 `InversifyBackend` 的 eager 单例
 * 实例化钉死成 `undefined`（端口到了也不回头）。两种都是静默缺陷。
 *
 * 缺席是**正常形态**：worker 现在独立进程跑（`backend-ts/src/worker.ts`），
 * 那时 `/read` 退化为读最近采样快照。
 */
export const DEVICE_PREVIEW: unique symbol = Symbol.for('zjarlin.iot.device-preview')

const LATEST = 'IotAggregateLatest'
const TELEMETRY = 'IotAggregateTelemetry'
const COLLECTION_STATE = 'IotConnectionCollectionState'
const EVENT = 'IotObservedEvent'
const OPERATION = 'IotOperation'
const CONNECTION = 'IotConnection'
const RELATION = 'BaseNodeRelation'
const STATE = 'IotAssemblyState'

/** Kotlin `TelemetryQueries.events(owner, after, 200)` 的硬编码上限。 */
const EVENT_LIMIT = 200
/** Kotlin `OperationStore.history()` 的硬编码上限。 */
const OPERATION_LIMIT = 200
/** `/history-page` 默认窗口 24 小时（`/history` 是 1 小时，别混用）。 */
const DEFAULT_WINDOW_MILLIS = 24 * 60 * 60 * 1000
/** `/history` 是 1 小时窗口（`/history-page` 是 24 小时，别混用）。 */
const HISTORY_WINDOW_MILLIS = 60 * 60 * 1000
const MAX_WINDOW_MILLIS = 31 * 24 * 60 * 60 * 1000
const DEFAULT_HISTORY_LIMIT = 200
const MINUTE_MILLIS = 60_000
const DAY_MILLIS = 24 * 60 * 60 * 1000

@Single()
export class TelemetryQueryService {
  private readonly db: AssemblyDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = legacyDbOf(connection)
  }

  /**
   * 采集 worker 的真读端口 —— **调用期**解析，构造期不碰。
   *
   * 理由见 {@link DEVICE_PREVIEW}：它是一个「可能没有」的宿主端口，而构造注入
   * 的两种写法（`@inject` / `@optionalInject`）在宿主真实绑定顺序下都会变成
   * 静默缺陷（整站 404，或者永远 undefined）。`resolveService` 每次都问当前容器，
   * 所以「先起 HTTP、后起 worker」与「只有 HTTP」两种形态都得到确定的语义。
   */
  private get devicePreview(): DevicePreview | undefined {
    return resolveService(DEVICE_PREVIEW)
  }

  /** `GET /iot/{kind}/assembly/latest?id=` → `Observation[]`。 */
  async latest(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
  ): Promise<readonly Observation[]> {
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const rows = await repoOf(manager, LATEST)
      .createQueryBuilder('l')
      .select([])
      .addSelect('CAST(l.propertyId AS TEXT)', 'id')
      .addSelect('l.sampledAt', 'sampled_at')
      .addSelect('CAST(l.propertyId AS TEXT)', 'property_id')
      .addSelect('l.identifier', 'identifier')
      .addSelect('CAST(l.value AS TEXT)', 'value')
      .addSelect('CAST(l.rawValue AS TEXT)', 'raw_value')
      .addSelect('l.quality', 'quality')
      .addSelect('l.sourceTime', 'source_time')
      .addSelect('l.error', 'error')
      .innerJoin('IotNode', 'p', 'p.id = l.propertyId AND p.archived = :notArchived', { notArchived: false })
      .where('CAST(l.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .orderBy('l.identifier', 'ASC')
      .getRawMany<SampleRow>()
    return rows.map(observationOf)
  }

  /**
   * `POST /iot/{kind}/assembly/read?id=&component=` → `PropertySample[]`。
   *
   * 对应 Kotlin `DeviceOperations.preview()`：按 component 选点后租真实会话读一次。
   * 进程内 worker 存在时经注入的 {@link DevicePreview} 端口真读设备；没有 worker 的
   * 形态（浏览器内嵌后端）退化为读最近采样快照——已有 latest 的点位照常回传，
   * 其余以 `WAITING` + 明确 error 告知「没有试读值」。绝不把「没读到」伪装成 `OK`。
   */
  async preview(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    component: string | null,
  ): Promise<readonly PropertySample[]> {
    if (kind !== 'device') {
      throw platformError('validation', '真实试读仅适用于设备，产品模板请使用离线校验')
    }
    const view = await this.views.view(kind, id, tenantId)
    const points = view.configuration.properties ?? []
    const components = view.configuration.components ?? []
    const prefixes = components.map((item) => `${item.key}.${item.instanceKey}.`)
    const readable = (point: { readonly key: string; readonly readAddress?: string | null }): boolean =>
      typeof point.readAddress === 'string' && point.readAddress.trim().length > 0

    let selected: ReadonlySet<string> | null = null
    if (component !== null) {
      const slot = component.trim()
      if (slot.length === 0 || slot === 'core') {
        const keys = points.filter((point) => readable(point) && prefixes.every((prefix) => !point.key.startsWith(prefix)))
          .map((point) => point.key)
        if (keys.length === 0) throw platformError('validation', '本体尚未配置可读点位')
        selected = new Set(keys)
      } else {
        if (!components.some((item) => `${item.key}.${item.instanceKey}` === slot)) {
          throw platformError('validation', '组件不属于当前设备')
        }
        const prefix = `${slot}.`
        const keys = points.filter((point) => point.key.startsWith(prefix) && readable(point))
          .map((point) => point.key)
        if (keys.length === 0) throw platformError('validation', '组件尚未配置可读点位')
        selected = new Set(keys)
      }
    }

    const readablePoints = selected === null ? points.filter(readable) : points.filter((point) => selected.has(point.key))
    // 有 worker 运行时就真连设备读一次；这是「立即读取设备」按钮的本意。
    if (this.devicePreview !== undefined && readablePoints.length > 0) {
      return await this.devicePreview.read(view, readablePoints)
    }
    // 无 worker（浏览器内嵌后端）时退化为最近采样快照，绝不把旧值伪装成刚读到。
    const samples = await this.latest(kind, id, tenantId)
    const byKey = new Map(samples.map((observation) => [observation.sample.key, observation.sample]))
    return readablePoints.map((point) => byKey.get(point.key) ?? {
      propertyId: point.id ?? point.key,
      key: point.key,
      value: null,
      rawValue: null,
      quality: 'WAITING',
      error: '当前宿主未接入设备采集运行时，暂无试读值',
    })
  }

  /**
   * `GET /iot/{kind}/assembly/status?id=` → `ConnectionStatusView[]`。
   *
   * Kotlin 的 `effective_state` 别名落到 data class 的 `state` 字段；四级判定
   * （DISABLED → WAITING → STALE → 存储状态）在 SQL 的 CASE 里一次算完。
   */
  async status(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
  ): Promise<readonly ConnectionStatusView[]> {
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const cutoff = this.timeValue(Date.now() - 120_000)
    const rows = await repoOf(manager, CONNECTION)
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'connection_id')
      .addSelect(
        "CASE WHEN NOT a.enabled OR NOT c.enabled THEN 'DISABLED' "
        + "WHEN s.connectionId IS NULL OR CAST(s.configurationRevision AS TEXT) <> CAST(a.revision AS TEXT) THEN 'WAITING' "
        + "WHEN s.nextPollAt < :cutoff THEN 'STALE' ELSE s.state END",
        'effective_state',
      )
      .addSelect('s.lastAttemptAt', 'last_attempt_at')
      .addSelect('s.lastSuccessAt', 'last_success_at')
      .addSelect('s.error', 'error')
      .innerJoin(RELATION, 'l', "l.toNodeId = c.id AND l.relation = 'USES_CONNECTION'")
      .innerJoin(STATE, 'a', 'a.ownerId = l.fromNodeId')
      .leftJoin(COLLECTION_STATE, 's', 's.deviceNodeId = l.fromNodeId AND s.connectionId = c.id')
      .where('CAST(l.fromNodeId AS TEXT) = :nodeId', { nodeId: nodeParam, cutoff })
      .orderBy('c.name', 'ASC')
      .getRawMany<StatusRow>()
    return rows.map((row) => ({
      connectionId: text(row.connection_id),
      state: text(row.effective_state),
      ...(isoText(row.last_attempt_at) === null ? {} : { lastAttemptAt: isoText(row.last_attempt_at)! }),
      ...(isoText(row.last_success_at) === null ? {} : { lastSuccessAt: isoText(row.last_success_at)! }),
      ...(nullText(row.error) === null ? {} : { error: nullText(row.error)! }),
    }))
  }

  /**
   * `GET /iot/{kind}/assembly/history-page` → `{ list, total }`。
   *
   * Kotlin `propertyKey` 过滤的是 `identifier`（不是 property_id），空串按不过滤；
   * 同一条 WHERE 同时用于 count 与列表，避免 total 与行数打架。
   */
  async historyPage(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    query: {
      from?: string | null
      to?: string | null
      pageNo?: number | null
      pageSize?: number | null
      propertyKey?: string | null
    },
  ): Promise<AssemblyHistoryPage> {
    const end = query.to ? new Date(query.to) : new Date()
    const start = query.from ? new Date(query.from) : new Date(end.getTime() - DEFAULT_WINDOW_MILLIS)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
      || start.getTime() >= end.getTime() || end.getTime() - start.getTime() > MAX_WINDOW_MILLIS) {
      throw platformError('validation', '查询范围须大于零且不超过 31 天')
    }
    const pageNo = query.pageNo ?? 1
    const pageSize = query.pageSize ?? 10
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > 100000
      || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw platformError('validation', '分页参数无效')
    }

    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const property = query.propertyKey?.trim() ? query.propertyKey.trim() : null
    const params = {
      nodeId: nodeParam,
      from: this.timeValue(start.getTime()),
      to: this.timeValue(end.getTime()),
      property,
    }
    const where = (qb: SelectQueryBuilder<ObjectLiteral>): SelectQueryBuilder<ObjectLiteral> => qb
      .where('CAST(t.deviceNodeId AS TEXT) = :nodeId', { nodeId: params.nodeId })
      .andWhere('t.sampledAt >= :from AND t.sampledAt < :to', { from: params.from, to: params.to })
      // 显式 CAST：property 为 null 时 pg 无法从 ":property IS NULL" 推断参数类型。
      .andWhere('(CAST(:property AS TEXT) IS NULL OR t.identifier = CAST(:property AS TEXT))', { property: params.property })

    const total = await where(repoOf(manager, TELEMETRY).createQueryBuilder('t')).getCount()
    const rows = await where(repoOf(manager, TELEMETRY)
      .createQueryBuilder('t')
      .select([])
      .addSelect('CAST(t.id AS TEXT)', 'id')
      .addSelect('t.sampledAt', 'sampled_at')
      .addSelect('CAST(t.propertyId AS TEXT)', 'property_id')
      .addSelect('t.identifier', 'identifier')
      .addSelect('CAST(t.value AS TEXT)', 'value')
      .addSelect('CAST(t.rawValue AS TEXT)', 'raw_value')
      .addSelect('t.quality', 'quality')
      .addSelect('t.sourceTime', 'source_time')
      .addSelect('t.error', 'error'))
      .orderBy('t.sampledAt', 'DESC')
      .addOrderBy('t.id', 'DESC')
      .limit(pageSize)
      .offset((pageNo - 1) * pageSize)
      .getRawMany<SampleRow>()
    return { list: rows.map(observationOf), total: String(total) }
  }

  /**
   * `GET /iot/{kind}/assembly/history?id=&from=&to=&propertyId=&limit=` → `Observation[]`。
   *
   * Kotlin `TelemetryQueries.history()`：默认 1 小时窗口、最多 31 天、limit 1..1000，
   * `propertyId` 是交互节点 id（与 `/history-page` 的 `propertyKey` 不同）。
   */
  async history(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    query: {
      from?: string | null
      to?: string | null
      propertyId?: string | null
      limit?: number | null
    },
  ): Promise<readonly Observation[]> {
    const { start, end } = this.rangeOf(query.from, query.to, HISTORY_WINDOW_MILLIS)
    const limit = query.limit ?? DEFAULT_HISTORY_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw platformError('validation', '查询条数须为 1 至 1000')
    }
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const propertyParam = cleanId(query.propertyId)
    const qb = repoOf(manager, TELEMETRY)
      .createQueryBuilder('t')
      .select([])
      .addSelect('CAST(t.id AS TEXT)', 'id')
      .addSelect('t.sampledAt', 'sampled_at')
      .addSelect('CAST(t.propertyId AS TEXT)', 'property_id')
      .addSelect('t.identifier', 'identifier')
      .addSelect('CAST(t.value AS TEXT)', 'value')
      .addSelect('CAST(t.rawValue AS TEXT)', 'raw_value')
      .addSelect('t.quality', 'quality')
      .addSelect('t.sourceTime', 'source_time')
      .addSelect('t.error', 'error')
      .where('CAST(t.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .andWhere('t.sampledAt >= :from AND t.sampledAt < :to', {
        from: this.timeValue(start.getTime()),
        to: this.timeValue(end.getTime()),
      })
    if (propertyParam !== null) {
      const bound = bindId(propertyParam) ?? propertyParam
      qb.andWhere('CAST(t.propertyId AS TEXT) = :propertyId', { propertyId: bound })
    }
    const rows = await qb.orderBy('t.sampledAt', 'DESC').addOrderBy('t.id', 'DESC')
      .limit(limit).getRawMany<SampleRow>()
    return rows.map(observationOf)
  }

  /** `GET /iot/{kind}/assembly/statistics?id=&from=&to=` → `PropertyStatistics[]`。 */
  async statistics(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    query: { from?: string | null; to?: string | null },
  ): Promise<readonly PropertyStatistics[]> {
    const { start, end } = this.rangeOf(query.from, query.to, DEFAULT_WINDOW_MILLIS)
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const numeric = this.numericValueSql('t')
    const rows = await repoOf(manager, TELEMETRY)
      .createQueryBuilder('t')
      .select([])
      .addSelect('t.identifier', 'identifier')
      .addSelect(`COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END)`, 'counted')
      .addSelect(`MIN(${numeric})`, 'min_value')
      .addSelect(`MAX(${numeric})`, 'max_value')
      .addSelect(`AVG(${numeric})`, 'avg_value')
      .addSelect('MIN(t.sampledAt)', 'first_at')
      .addSelect('MAX(t.sampledAt)', 'last_at')
      .where('CAST(t.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .andWhere('t.sampledAt >= :from AND t.sampledAt < :to', {
        from: this.timeValue(start.getTime()),
        to: this.timeValue(end.getTime()),
      })
      .groupBy('t.identifier')
      .orderBy('t.identifier', 'ASC')
      .getRawMany<StatisticsRow>()
    return rows.map((row) => ({
      key: text(row.identifier),
      count: Number(row.counted ?? 0),
      ...(numberOrNull(row.min_value) === null ? {} : { min: numberOrNull(row.min_value)! }),
      ...(numberOrNull(row.max_value) === null ? {} : { max: numberOrNull(row.max_value)! }),
      ...(numberOrNull(row.avg_value) === null ? {} : { average: numberOrNull(row.avg_value)! }),
      ...(isoText(row.first_at) === null ? {} : { firstAt: isoText(row.first_at)! }),
      ...(isoText(row.last_at) === null ? {} : { lastAt: isoText(row.last_at)! }),
    }))
  }

  /**
   * `GET /iot/{kind}/assembly/statistics/buckets?id=&propertyId=&from=&to=&bucketMillis=`
   * → `BucketStatistics[]`。桶起点按窗口起点向下取整，跨方言一致。
   */
  async bucketStatistics(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    query: {
      propertyId?: string | null
      from?: string | null
      to?: string | null
      bucketMillis?: number | null
    },
  ): Promise<readonly BucketStatistics[]> {
    const propertyParam = cleanId(query.propertyId)
    if (propertyParam === null) throw platformError('validation', 'propertyId 不能为空')
    const { start, end } = this.rangeOf(query.from, query.to, DEFAULT_WINDOW_MILLIS)
    const bucketMillis = query.bucketMillis ?? MINUTE_MILLIS
    if (!Number.isInteger(bucketMillis) || bucketMillis < 1000 || bucketMillis > DAY_MILLIS) {
      throw platformError('validation', '分桶宽度须在 1 秒至 24 小时之间')
    }
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const numeric = this.numericValueSql('t')
    const epoch = this.epochMillisSql('t', 'sampled_at')
    const startMillis = start.getTime()
    const bucketExpr = `(((${epoch}) - ${startMillis}) / ${bucketMillis}) * ${bucketMillis} + ${startMillis}`
    const rows = await repoOf(manager, TELEMETRY)
      .createQueryBuilder('t')
      .select([])
      .addSelect('t.identifier', 'identifier')
      .addSelect(bucketExpr, 'bucket_at')
      .addSelect(`COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END)`, 'counted')
      .addSelect(`MIN(${numeric})`, 'min_value')
      .addSelect(`MAX(${numeric})`, 'max_value')
      .addSelect(`AVG(${numeric})`, 'avg_value')
      .where('CAST(t.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .andWhere('CAST(t.propertyId AS TEXT) = :propertyId', {
        propertyId: bindId(propertyParam) ?? propertyParam,
      })
      .andWhere('t.sampledAt >= :from AND t.sampledAt < :to', {
        from: this.timeValue(startMillis),
        to: this.timeValue(end.getTime()),
      })
      .groupBy('t.identifier').addGroupBy(bucketExpr)
      .orderBy(bucketExpr, 'ASC')
      .getRawMany<BucketRow>()
    return rows.map((row) => ({
      key: text(row.identifier),
      bucketAt: Number(row.bucket_at ?? 0),
      count: Number(row.counted ?? 0),
      ...(numberOrNull(row.min_value) === null ? {} : { min: numberOrNull(row.min_value)! }),
      ...(numberOrNull(row.max_value) === null ? {} : { max: numberOrNull(row.max_value)! }),
      ...(numberOrNull(row.avg_value) === null ? {} : { average: numberOrNull(row.avg_value)! }),
    }))
  }

  /** `GET /iot/{kind}/assembly/events?id=&after=` → `AssemblyEventView[]`。 */
  async events(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
    after?: string | null,
  ): Promise<readonly AssemblyEventView[]> {
    const cursor = after === null || after === undefined || after.trim().length === 0 ? 0 : Number(after)
    if (!Number.isSafeInteger(cursor) || cursor < 0 || (after !== null && after !== undefined && !/^\d+$/.test(after.trim()))) {
      throw platformError('validation', '事件游标无效')
    }
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const cursorParam = String(cursor)
    const rows = await repoOf(manager, EVENT)
      .createQueryBuilder('e')
      .select([])
      .addSelect('CAST(e.id AS TEXT)', 'id')
      .addSelect('e.interactionKey', 'interaction_key')
      .addSelect('e.source', 'source')
      .addSelect('e.sourceTime', 'source_time')
      .addSelect('e.receivedAt', 'received_at')
      .addSelect('CAST(e.data AS TEXT)', 'data')
      .where('CAST(e.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      // 两方言都能把十进制字符串参数按 bigint 列 affinity 解析，不用 PG 专有的 ::bigint。
      .andWhere('e.id > :cursor', { cursor: cursorParam })
      .orderBy('e.id', 'ASC')
      .limit(EVENT_LIMIT)
      .getRawMany<EventRow>()
    return rows.map((row) => ({
      id: text(row.id),
      key: text(row.interaction_key),
      source: text(row.source),
      ...(isoText(row.source_time) === null ? {} : { sourceTime: isoText(row.source_time)! }),
      receivedAt: isoText(row.received_at) ?? '',
      data: jsonValue(row.data),
    }))
  }

  /** `GET /iot/{kind}/assembly/operations?id=` → `OperationRecord[]`。 */
  async operations(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
  ): Promise<readonly OperationRecord[]> {
    const manager = await this.db.manager()
    const nodeParam = bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
    const rows = await repoOf(manager, OPERATION)
      .createQueryBuilder('o')
      .select([])
      .addSelect('CAST(o.id AS TEXT)', 'id')
      .addSelect('o.requestKey', 'request_key')
      .addSelect('o.kind', 'kind')
      .addSelect('o.interactionKey', 'interaction_key')
      .addSelect('o.state', 'state')
      .addSelect('CAST(o.input AS TEXT)', 'input')
      .addSelect('CAST(o.result AS TEXT)', 'result')
      .addSelect('o.createdAt', 'created_at')
      .addSelect('o.completedAt', 'completed_at')
      .where('CAST(o.deviceNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .orderBy('o.createdAt', 'DESC')
      .limit(OPERATION_LIMIT)
      .getRawMany<OperationRow>()
    return rows.map((row) => ({
      id: text(row.id),
      requestKey: text(row.request_key),
      kind: text(row.kind),
      key: text(row.interaction_key),
      state: text(row.state),
      input: jsonValue(row.input),
      result: jsonValue(row.result),
      createdAt: isoText(row.created_at) ?? '',
      ...(isoText(row.completed_at) === null ? {} : { completedAt: isoText(row.completed_at)! }),
    }))
  }

  /** 统计/历史共用窗口校验：必须正区间且不超过 31 天；默认窗口各端点不同。 */
  private rangeOf(
    from: string | null | undefined,
    to: string | null | undefined,
    defaultWindowMillis: number,
  ): { readonly start: Date; readonly end: Date } {
    const end = to ? new Date(to) : new Date()
    const start = from ? new Date(from) : new Date(end.getTime() - defaultWindowMillis)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
      || start.getTime() >= end.getTime() || end.getTime() - start.getTime() > MAX_WINDOW_MILLIS) {
      throw platformError('validation', '查询范围须大于零且不超过 31 天')
    }
    return { start, end }
  }

  /** Kotlin `Connection.numericValueSql`：仅数值 JSON 参与 min/max/avg。 */
  private numericValueSql(alias: string): string {
    if (this.db.dialect === 'sqlite') {
      return `CASE WHEN json_valid(${alias}.value) AND json_type(${alias}.value) IN ('integer','real') `
        + `THEN CAST(json_extract(${alias}.value,'$') AS REAL) END`
    }
    return `CASE WHEN jsonb_typeof(${alias}.value)='number' THEN (${alias}.value #>> '{}')::double precision END`
  }

  /** Kotlin `Connection.epochMillisSql`：`bucket_at` 用 UTC 毫秒，跨方言一致。 */
  private epochMillisSql(alias: string, column: string): string {
    const value = `${alias}.${column}`
    if (this.db.dialect === 'sqlite') {
      return `CASE WHEN typeof(${value})='text' THEN CAST(ROUND((julianday(${value}) - 2440587.5) * 86400000) AS INTEGER) `
        + `ELSE CAST(${value} AS INTEGER) END`
    }
    return `(extract(epoch from ${value}) * 1000)::bigint`
  }

  /** PG 用 ISO 字符串、sql.js 用整数毫秒，与两种方言的列物理类型对齐。 */
  private timeValue(millis: number): string | number {
    return this.db.dialect === 'sqlite' ? millis : new Date(millis).toISOString()
  }
}

// ------------------------------------------------------------------ 行形状

interface SampleRow {
  readonly id: unknown
  readonly sampled_at: unknown
  readonly property_id: unknown
  readonly identifier: unknown
  readonly value: unknown
  readonly raw_value: unknown
  readonly quality: unknown
  readonly source_time: unknown
  readonly error: unknown
}

interface StatusRow {
  readonly connection_id: unknown
  readonly effective_state: unknown
  readonly last_attempt_at: unknown
  readonly last_success_at: unknown
  readonly error: unknown
}

interface EventRow {
  readonly id: unknown
  readonly interaction_key: unknown
  readonly source: unknown
  readonly source_time: unknown
  readonly received_at: unknown
  readonly data: unknown
}

interface OperationRow {
  readonly id: unknown
  readonly request_key: unknown
  readonly kind: unknown
  readonly interaction_key: unknown
  readonly state: unknown
  readonly input: unknown
  readonly result: unknown
  readonly created_at: unknown
  readonly completed_at: unknown
}

interface StatisticsRow {
  readonly identifier: unknown
  readonly counted: unknown
  readonly min_value: unknown
  readonly max_value: unknown
  readonly avg_value: unknown
  readonly first_at: unknown
  readonly last_at: unknown
}

interface BucketRow {
  readonly identifier: unknown
  readonly bucket_at: unknown
  readonly counted: unknown
  readonly min_value: unknown
  readonly max_value: unknown
  readonly avg_value: unknown
}

/** Kotlin `PropertyStatistics` / `BucketStatistics` 的 JSON 形状。 */
export interface PropertyStatistics {
  readonly key: string
  readonly count: number
  readonly min?: number
  readonly max?: number
  readonly average?: number
  readonly firstAt?: string
  readonly lastAt?: string
}

export interface BucketStatistics {
  readonly key: string
  readonly bucketAt: number
  readonly count: number
  readonly min?: number
  readonly max?: number
  readonly average?: number
}

function cleanId(value: string | null | undefined): string | null {
  return value === null || value === undefined || value.trim().length === 0 ? null : value
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function observationOf(row: SampleRow): Observation {
  const sourceTime = epochMillisOf(row.source_time)
  return {
    id: text(row.id),
    sampledAt: isoText(row.sampled_at) ?? '',
    sample: {
      propertyId: text(row.property_id),
      key: text(row.identifier),
      value: jsonValue(row.value),
      rawValue: jsonValue(row.raw_value),
      quality: text(row.quality),
      ...(sourceTime === null ? {} : { sourceTimeMillis: sourceTime }),
      ...(nullText(row.error) === null ? {} : { error: nullText(row.error)! }),
    },
  }
}

/** 任意方言的时间列 → ISO-8601；解析不出来时回退原文，让前端 `new Date` 自己判断。 */
function isoText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }
  if (typeof value === 'number') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  const textValue = String(value).trim()
  if (textValue.length === 0) return null
  if (/^\d+$/.test(textValue)) {
    const date = new Date(Number(textValue))
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  const date = new Date(textValue)
  return Number.isNaN(date.getTime()) ? textValue : date.toISOString()
}

function epochMillisOf(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  const textValue = String(value).trim()
  if (/^\d+$/.test(textValue)) return Number(textValue)
  const parsed = Date.parse(textValue)
  return Number.isNaN(parsed) ? null : parsed
}

/** JSONB/sql.js TEXT → 对象。Kotlin 写 `null` 时列里是字符串 `"null"`。 */
function jsonValue(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function nullText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
