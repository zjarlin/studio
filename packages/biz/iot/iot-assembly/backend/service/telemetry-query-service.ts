/**
 * 装配运行时的五条只读查询：`latest` / `status` / `history-page` / `events` /
 * `operations`，对应 Kotlin `TelemetryQueries` + `OperationStore.history()`。
 *
 * 入口统一走 `AssemblyViewService.ownerNodeId()`（资产存在性 + 归档 + 租户），
 * 所以这里只处理「拿到 nodeId 之后」的时序与状态查询。
 *
 * ## 跨方言
 *
 * - 所有查询都是多表 join / 聚合 / CASE，`grm-db` 的模型端口表达不了，走裸
 *   `query()`；占位符由 {@link bindingsOf} 生成（PG `$n`、sql.js `?`）；
 * - PG 的 `sampled_at` 等是 `timestamptz`，`pg` 交 `Date`；sql.js 写的是整数
 *   毫秒，`getRawMany` 交 number。读侧统一经 {@link isoText} 转 ISO 字符串；
 * - JSONB / TEXT 混用的列在 SELECT 里显式 `CAST(... AS TEXT)`（裸 SQL 不经
 *   描述符投影），由 {@link jsonValue} 还原对象；
 * - 19 位雪花号列同样显式 `CAST(... AS TEXT)`，避免 sql.js 舍成 double；
 * - 时间比较参数按方言给：PG 用 ISO 字符串，sql.js 用整数毫秒（见 `sql.ts` 的方言适配器）。
 */
import { inject, resolveService, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import { bindingsOf, dialectOf, type SqlDialect } from '../sql.ts'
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

/** 本包运行时查询面：裸 SQL 读 + 方言判定（由 `sql.ts` 的适配器收口）。 */
export interface TelemetryDbConnection extends Pick<Db, 'connection' | 'query' | 'dialect'> {}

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

/** 遥测列表的统一投影；`id` / `property_id` 的 CAST 为裸 SQL 必需。 */
function sampleColumns(): string {
  return `CAST(t.id AS TEXT) AS id, t.sampled_at AS sampled_at, `
    + `CAST(t.property_id AS TEXT) AS property_id, t.identifier AS identifier, `
    + `CAST(t.value AS TEXT) AS value, CAST(t.raw_value AS TEXT) AS raw_value, `
    + `t.quality AS quality, t.source_time AS source_time, t.error AS error`
}

@Single()
export class TelemetryQueryService {
  private readonly dialect: SqlDialect

  constructor(
    @inject(GRM_DB) private readonly db: TelemetryDbConnection,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.dialect = dialectOf(this.db)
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const b = bindingsOf(this.db)
    // 参数必须在拼 SQL 前按出现顺序 add：PG 的 $n 编号跟着 add 顺序走。
    const node = this.dialect.idEquals('l.device_node_id', nodeId, b)
    const rows = (await this.db.query<SampleRow>(
      `SELECT CAST(l.property_id AS TEXT) AS id, l.sampled_at AS sampled_at, `
      + `CAST(l.property_id AS TEXT) AS property_id, l.identifier AS identifier, `
      + `CAST(l.value AS TEXT) AS value, CAST(l.raw_value AS TEXT) AS raw_value, `
      + `l.quality AS quality, l.source_time AS source_time, l.error AS error `
      + `FROM iot_aggregate_latest l `
      + `JOIN iot_node p ON p.id = l.property_id AND p.archived = FALSE `
      + `WHERE ${node} `
      + `ORDER BY l.identifier ASC`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const b = bindingsOf(this.db)
    // CASE 在 SELECT 里先出现，cutoff 的参数必须先 add。
    const cutoff = b.add(this.dialect.timeValue(Date.now() - 120_000))
    const node = this.dialect.idEquals('l.from_node_id', nodeId, b)
    const rows = (await this.db.query<StatusRow>(
      `SELECT CAST(c.id AS TEXT) AS connection_id, `
      + `CASE WHEN NOT a.enabled OR NOT c.enabled THEN 'DISABLED' `
      + `WHEN s.connection_id IS NULL `
      + `  OR CAST(s.configuration_revision AS TEXT) <> CAST(a.revision AS TEXT) THEN 'WAITING' `
      + `WHEN s.next_poll_at < ${cutoff} THEN 'STALE' ELSE s.state END AS effective_state, `
      + `s.last_attempt_at AS last_attempt_at, s.last_success_at AS last_success_at, `
      + `s.error AS error `
      + `FROM iot_connection c `
      + `JOIN base_node_relation l ON l.to_node_id = c.id AND l.relation = 'USES_CONNECTION' `
      + `JOIN iot_assembly_state a ON a.owner_id = l.from_node_id `
      + `LEFT JOIN iot_connection_collection_state s `
      + `  ON s.device_node_id = l.from_node_id AND s.connection_id = c.id `
      + `WHERE ${node} `
      + `ORDER BY c.name ASC`,
      b.bindings,
    )).rows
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

    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const property = query.propertyKey?.trim() ? query.propertyKey.trim() : null
    // count 与列表用同一段 WHERE 文本，参数按同一顺序绑定。
    const whereOf = (b: ReturnType<typeof bindingsOf>): string => {
      const node = this.dialect.idEquals('t.device_node_id', nodeId, b)
      const from = b.add(this.dialect.timeValue(start.getTime()))
      const to = b.add(this.dialect.timeValue(end.getTime()))
      // 显式 CAST：property 为 null 时 pg 无法从 "$1 IS NULL" 推断参数类型。
      const p1 = b.add(property)
      const p2 = b.add(property)
      return `WHERE ${node} `
        + `AND t.sampled_at >= ${from} AND t.sampled_at < ${to} `
        + `AND (CAST(${p1} AS TEXT) IS NULL OR t.identifier = CAST(${p2} AS TEXT))`
    }
    const countBindings = bindingsOf(this.db)
    const countRows = (await this.db.query<{ readonly n: unknown }>(
      `SELECT COUNT(*) AS n FROM iot_aggregate_telemetry t ${whereOf(countBindings)}`,
      countBindings.bindings,
    )).rows
    const total = Number(countRows[0]?.n ?? 0)

    const b = bindingsOf(this.db)
    const where = whereOf(b)
    const limit = b.add(pageSize)
    const offset = b.add((pageNo - 1) * pageSize)
    const rows = (await this.db.query<SampleRow>(
      `SELECT ${sampleColumns()} FROM iot_aggregate_telemetry t ${where} `
      + `ORDER BY t.sampled_at DESC, t.id DESC LIMIT ${limit} OFFSET ${offset}`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const propertyParam = cleanId(query.propertyId)
    const b = bindingsOf(this.db)
    const node = this.dialect.idEquals('t.device_node_id', nodeId, b)
    const from = b.add(this.dialect.timeValue(start.getTime()))
    const to = b.add(this.dialect.timeValue(end.getTime()))
    // add 顺序必须与 SQL 里的出现顺序一致：SQLite 的 `?` 按位置取 bindings。
    // propertyId 来自 URL，可能是非十进制串；idEquals 对这种值直接给恒假，不查库。
    const property = propertyParam === null ? '' : ` AND ${this.dialect.idEquals('t.property_id', propertyParam, b)}`
    const where = `WHERE ${node} `
      + `AND t.sampled_at >= ${from} `
      + `AND t.sampled_at < ${to}`
      + property
    const rows = (await this.db.query<SampleRow>(
      `SELECT ${sampleColumns()} FROM iot_aggregate_telemetry t ${where} `
      + `ORDER BY t.sampled_at DESC, t.id DESC LIMIT ${b.add(limit)}`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const numeric = this.dialect.numericValueSql('t')
    const b = bindingsOf(this.db)
    const node = this.dialect.idEquals('t.device_node_id', nodeId, b)
    const rows = (await this.db.query<StatisticsRow>(
      `SELECT t.identifier AS identifier, `
      + `COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END) AS counted, `
      + `MIN(${numeric}) AS min_value, MAX(${numeric}) AS max_value, `
      + `AVG(${numeric}) AS avg_value, MIN(t.sampled_at) AS first_at, `
      + `MAX(t.sampled_at) AS last_at `
      + `FROM iot_aggregate_telemetry t `
      + `WHERE ${node} `
      + `AND t.sampled_at >= ${b.add(this.dialect.timeValue(start.getTime()))} `
      + `AND t.sampled_at < ${b.add(this.dialect.timeValue(end.getTime()))} `
      + `GROUP BY t.identifier ORDER BY t.identifier ASC`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const numeric = this.dialect.numericValueSql('t')
    const epoch = this.dialect.epochMillisSql('t', 'sampled_at')
    const startMillis = start.getTime()
    const bucketExpr = `(((${epoch}) - ${startMillis}) / ${bucketMillis}) * ${bucketMillis} + ${startMillis}`
    const b = bindingsOf(this.db)
    const node = this.dialect.idEquals('t.device_node_id', nodeId, b)
    const property = this.dialect.idEquals('t.property_id', propertyParam, b)
    const rows = (await this.db.query<BucketRow>(
      `SELECT t.identifier AS identifier, ${bucketExpr} AS bucket_at, `
      + `COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END) AS counted, `
      + `MIN(${numeric}) AS min_value, MAX(${numeric}) AS max_value, `
      + `AVG(${numeric}) AS avg_value `
      + `FROM iot_aggregate_telemetry t `
      + `WHERE ${node} `
      + `AND ${property} `
      + `AND t.sampled_at >= ${b.add(this.dialect.timeValue(startMillis))} `
      + `AND t.sampled_at < ${b.add(this.dialect.timeValue(end.getTime()))} `
      + `GROUP BY t.identifier, ${bucketExpr} ORDER BY ${bucketExpr} ASC`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const b = bindingsOf(this.db)
    const node = this.dialect.idEquals('e.device_node_id', nodeId, b)
    const rows = (await this.db.query<EventRow>(
      `SELECT CAST(e.id AS TEXT) AS id, e.interaction_key AS interaction_key, `
      + `e.source AS source, e.source_time AS source_time, `
      + `e.received_at AS received_at, CAST(e.data AS TEXT) AS data `
      + `FROM iot_observed_event e `
      + `WHERE ${node} `
      // 两方言都能把十进制字符串参数按 bigint 列 affinity 解析，不用 PG 专有的 ::bigint。
      + `AND e.id > ${b.add(String(cursor))} `
      + `ORDER BY e.id ASC LIMIT ${b.add(EVENT_LIMIT)}`,
      b.bindings,
    )).rows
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
    const nodeId = await this.views.ownerNodeId(kind, id, tenantId)
    const b = bindingsOf(this.db)
    const node = this.dialect.idEquals('o.device_node_id', nodeId, b)
    const rows = (await this.db.query<OperationRow>(
      `SELECT CAST(o.id AS TEXT) AS id, o.request_key AS request_key, o.kind AS kind, `
      + `o.interaction_key AS interaction_key, o.state AS state, `
      + `CAST(o.input AS TEXT) AS input, CAST(o.result AS TEXT) AS result, `
      + `o.created_at AS created_at, o.completed_at AS completed_at `
      + `FROM iot_operation o `
      + `WHERE ${node} `
      + `ORDER BY o.created_at DESC LIMIT ${b.add(OPERATION_LIMIT)}`,
      b.bindings,
    )).rows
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
