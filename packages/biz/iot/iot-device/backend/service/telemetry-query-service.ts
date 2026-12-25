/**
 * 装配运行时的五条只读查询：`latest` / `status` / `history-page` / `events` /
 * `operations`，对应 Kotlin `TelemetryQueries` + `OperationStore.history()`。
 *
 * 入口统一走 `AssemblyViewService.ownerNodeId()`（资产存在性 + 归档 + 租户），
 * 所以这里只处理「拿到 nodeId 之后」的时序与状态查询。
 *
 * ## 端口能表达什么、不能表达什么
 *
 * 谓词读端口（`db.queries()`）只有判据 + 排序 + 区间，所以本文件分成两类：
 *
 * | 读 | 走哪条 | 为什么 |
 * | --- | --- | --- |
 * | `latest` / `events` / `operations` / `history` / `history-page` | `queries()` | 判据都是等值、`oneOf`、`>=`、`<`，端口全覆盖 |
 * | `statistics` / `bucketStatistics` | 裸 SQL（`namedResultOf(await db.client().rawSql())`） | 需要 `COUNT/MIN/MAX/AVG` + `GROUP BY` + 分桶表达式；端口没有聚合入口 |
 *
 * 聚合那两条**故意**保留裸 SQL：拆成「把窗口内的行全读回 JS 再算」在 31 天窗口上
 * 是几十万行的一次传输（`/history-page` 一页只有 20 条，总数却可能是几十万），
 * 而分桶表达式本身是方言函数（PG 的 `extract(epoch …)` / sql.js 的 `julianday`），
 * 判据层表达不了。两处的方言分支与理由都写在各自的方法上。
 *
 * ## 跨方言要点
 *
 * - PG 的 `sampled_at` 等是 `timestamptz`，`pg` 交 `Date`；sql.js 写的是整数
 *   毫秒，读回 number。读侧统一经 {@link isoText} 转 ISO 字符串，
 *   前端 `new Date(value)` 两种方言都能解析。
 * - `value` / `raw_value` / `data` / `input` / `result` 在 PG 是 JSONB（驱动直接
 *   parse 成对象）、sql.js 是 TEXT；{@link jsonValue} 两种形状都收。
 * - 所有编号列由描述符判成 `bigint` 并自动 `cast(… as text)`，调用点不写 CAST。
 * - 时间比较参数按方言给：PG 用 ISO 字符串（`timestamptz` 能直接比），
 *   sql.js 用整数毫秒（与 Kotlin sqlite-jdbc 写入的 `Timestamp` 同口径）。
 */
import { AssemblyViewService } from './assembly-view-service.ts'
import { inject, getServiceOptional, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  type Db,
  type FieldFilter,
  type QueryOptions, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type {
  AssemblyEventView,
  AssemblyHistoryPage,
  ConnectionStatusView,
  Observation,
  OperationRecord,
  PropertySample,
  PropertyConfiguration,
  AssemblyView,
} from '../../shared/assembly.ts'
import { bindId } from '@zjarlin/entity-model/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { instantMillisOrNull } from '@zjarlin/platform-wire/backend'
import { javaLongOrNullOf } from '@zjarlin/scalar-kit'
import type {
import { AssemblyViewService } from './assembly-view-service.ts'
import { compileAssemblyPlan } from './assembly-plan.ts'
import { boolOf, effectiveConnectionStateOf, epochMillisOf, STALE_MILLIS } from './connection-state.ts'
import { greaterThan, lessThan } from './value-predicates.ts'
// JSON 原文保真与 `Instant.toString()` 形状都放在 `shared/`：它们是**协议形状**，
// 前端要靠同一份判据判断「这个时间串能不能 `new Date`」「这个数字是不是被舍过」。
// 两处各写一份的后果不是多几行，是同一行在服务端与前端看起来不同（实测过：
// `sampledAt` 在服务端给微秒、前端只认毫秒）。
import { parseJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { instantText } from '../../shared/instant-text.ts'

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
 * 未在当前进程启动 worker 时，`/read` 读取最近的采样快照。
 */
export const DEVICE_PREVIEW: unique symbol = Symbol.for('zjarlin.iot.device-preview')

/**
 * 本服务要的连接面。
 *
 * 三项，各有不可替代的用处：
 *
 * - `queries()` —— 谓词读端口，五个列表查询都走它；
 * - `dialect()` —— 时间参数与分桶表达式的方言分支（见文件头）；
 * - `query()` —— `statistics` / `bucketStatistics` 的两条聚合语句（端口没有聚合入口）。
 *
 * `query()` 是**读**用的，所以这里不收 `writes()` / `transaction()`：这个服务
 * 从来不改一行。
 */
export interface TelemetryDbConnection extends Pick<Db, 'queries' | 'dialect' | 'query' | 'client'> {}

const LATEST = 'IotAggregateLatest'
const TELEMETRY = 'IotAggregateTelemetry'
const COLLECTION_STATE = 'IotConnectionCollectionState'
const EVENT = 'IotObservedEvent'
const OPERATION = 'IotOperation'
const CONNECTION = 'IotConnection'
const RELATION = 'BaseNodeRelation'
const STATE = 'IotAssemblyState'
const NODE = 'IotNode'

const USES_CONNECTION_EDGE = 'USES_CONNECTION'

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

/** `iot_aggregate_telemetry` / `iot_aggregate_latest` 共用的样本投影。 */
const SAMPLE_PROPERTIES = [
  'sampledAt', 'propertyId', 'identifier', 'value', 'rawValue', 'quality', 'sourceTime', 'error',
] as const

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const TELEMETRY_QUERY_SERVICE: ServiceToken<TelemetryQueryService> =
  Symbol.for('zjarlin.iot-device.telemetry-query') as ServiceToken<TelemetryQueryService>

@Single(TELEMETRY_QUERY_SERVICE)
export class TelemetryQueryService {
  private readonly db: TelemetryDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = connection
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
    return getServiceOptional(DEVICE_PREVIEW)
  }

  /** `GET /iot/{kind}/assembly/latest?id=` → `Observation[]`。 */
  async latest(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
  ): Promise<readonly Observation[]> {
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    const rows = await this.rowsOf<SampleRow>(LATEST, ['propertyId', ...SAMPLE_PROPERTIES], {
      filters: [{ kind: 'equals', property: 'deviceNodeId', value: nodeParam }],
      orders: [{ property: 'identifier', direction: 'asc' }],
    })
    // 原 SQL 的 `innerJoin iot_node p on p.id = l.propertyId AND p.archived = false`：
    // 点位节点被归档就不出现。判据在 `iot_node` 上，只能另查一次 —— 交互实例
    // 自己没有租户列，归属由 owner 决定（owner 已在入口校验），所以这里**不带租户**。
    const alive = await this.unarchivedNodeIds(rows.map((row) => String(row.propertyId)))
    // 计算点位的 `property_id` 是 `iot_computed_point.id`，不是图节点 id，会被上面
    // 那条「未归档」判据整批滤掉。它们的可见性跟着所属设备走（设备归档时整台设备的
    // 装配已经不采集了），所以这里按设备节点补一份 id 白名单。
    // 只在「有行没通过节点校验」时多查一次：常态下这张表只有普通测点，零额外开销。
    const computed = alive.size < rows.length
      ? await this.computedPointIds(nodeParam)
      : new Set<string>()
    return rows
      .filter((row) => alive.has(String(row.propertyId)) || computed.has(String(row.propertyId)))
      .map((row) => observationOf(row, String(row.propertyId)))
  }

  /** 某台设备上的计算点 id 集合（只读一列，供 {@link latest} 放行）。 */
  private async computedPointIds(nodeId: string): Promise<ReadonlySet<string>> {
    const rows = namedResultOf<{ readonly id: unknown }>(await this.db.client().rawSql(
      `SELECT CAST(id AS TEXT) AS id FROM iot_computed_point `
      + `WHERE CAST(device_node_id AS TEXT) = ${this.placeholder(1)}`,
      [nodeId],
    ))
    return new Set(rows.rows.map((row) => String(row.id)))
  }

  /**
   * `POST /iot/{kind}/assembly/read?id=&component=` → `PropertySample[]`。
   *
   * 对应 Kotlin `DeviceOperations.preview()`：按 component 选点后租真实会话读一次。
   * 进程内 worker 存在时经注入的 {@link DevicePreview} 端口真读设备；没有 worker 的
   * 形态（浏览器内嵌后端）退化为读最近采样快照——已有 latest 的点位照常回传，
   * 其余以 `WAITING` + 明确 error 告知「没有试读值」。绝不把「没读到」伪装成 `OK`。
   *
   * `key` 非空时只读这一个点：`GET /thing/properties/:key` 在 JVM 上传的是
   * `preview(owner, setOf(key))`，只拉一格时不能顺带轮询整台设备。`component`
   * 与 `key` 同时给出时按 `key` 过滤（JVM 不把这两个参数组合使用）。
   */
  async preview(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    component: string | null,
    key: string | null = null,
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
      // Kotlin 只做 `slot.isBlank()`，**不 trim**：`" core "` 落进 else 分支，
      // 与任何 `${key}.${instanceKey}` 都不相等，于是报「组件不属于当前设备」。
      // 实测 `:48099`：`component=%20` → 本体尚未配置可读点位；
      // `component=%20core%20` → 组件不属于当前设备。`isBlank()` 覆盖
      // 空格 / `\t` / `\u00A0` 等 `Character.isWhitespace` 的字符。
      const slot = component
      if (isBlankJava(slot) || slot === 'core') {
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

    // 「设备尚未配置物模型」必须在**选点之后**：Kotlin 的调用点顺序是
    // 控制器先按 `component` 选点（`IotAssemblyController` 里那段 `when`），
    // 再把 `keys` 交给 `DeviceOperations.preview()`，后者才 `reader.plan(view)`
    // —— `DevicePlans.compile` 的 `require(core != null || components.isNotEmpty())`
    // 就在这里。实测 `:48099` 空装配上：
    //
    // | 请求 | JVM |
    // | --- | --- |
    // | `POST /assembly/read`（无 component）| `设备尚未配置物模型` |
    // | `?component=%20` / `?component=core` | `本体尚未配置可读点位` |
    // | `?component=%20core%20` | `组件不属于当前设备` |
    //
    // 修前把编译计划提到最前，后两行会错误地变成「设备尚未配置物模型」。
    compileAssemblyPlan(view)
    let readablePoints = selected === null ? points.filter(readable) : points.filter((point) => selected.has(point.key))
    if (key !== null) {
      // 空白 key 视为「目标不存在」而不是「没指定」：`null` 才是全量语义。
      // 若把 `''` 当没传，未来任何调用点传空串都会静默退回整机轮询 ——
      // 这条单点端点当初的缺陷正是这样「看起来正常、实际读了全部」。
      const wanted = key.trim()
      readablePoints = wanted === '' ? [] : readablePoints.filter((point) => point.key === wanted)
    }
    // 有 worker 运行时就真连设备读一次；这是「立即读取设备」按钮的本意。
    if (this.devicePreview !== undefined && readablePoints.length > 0) {
      return await this.devicePreview.read(view, readablePoints)
    }
    // 无 worker（浏览器内嵌后端）时退化为最近采样快照，绝不把旧值伪装成刚读到。
    // 单点读取不存在的键仍返回空数组：控制器据此回 404，不能让 `latest` 把
    // 整台设备的旧值带回，也不能在这里另造一条 `WAITING` 冒充「目标点位」。
    const samples = key !== null && readablePoints.length === 0
      ? []
      : await this.latest(kind, id, tenantId)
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
   * （DISABLED → WAITING → STALE → 存储状态）原来在 SQL 的 `CASE` 里算。
   *
   * 现在挪到 JS：`CASE` 的四个分支里有两个是**跨两行**的比较（装配的 `enabled`
   * 与连接的 `enabled`、采集状态的 `configurationRevision` 与装配的 `revision`），
   * 而原 SQL 为此要 `CONNECTION ⋈ RELATION ⋈ STATE ⋈ COLLECTION_STATE` 四表 join。
   * 段数与行数都在「一台设备几条连接」这个量级上，读四段再判比分四次 join 便宜
   * 也更好读。分支顺序逐条照抄原 `CASE`。
   */
  async status(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
  ): Promise<readonly ConnectionStatusView[]> {
    const nodeParam = await this.nodeOf(kind, id, tenantId)

    // ① USES_CONNECTION 边：这台设备用了哪些连接。
    const edges = await this.rowsOf<{ readonly toNodeId: unknown }>(RELATION, ['toNodeId'], {
      filters: [
        { kind: 'equals', property: 'fromNodeId', value: nodeParam },
        { kind: 'equals', property: 'relation', value: USES_CONNECTION_EDGE },
      ],
    })
    const connectionIds = [...new Set(edges.map((edge) => String(edge.toNodeId)))]
    if (connectionIds.length === 0) return []

    // ② 装配状态：原 SQL 的 `innerJoin iot_assembly_state a`（没有这一行就整条不出现）。
    const stateRows = await this.rowsOf<{ readonly revision: unknown; readonly enabled: unknown }>(
      STATE,
      ['revision', 'enabled'],
      { filters: [{ kind: 'equals', property: 'ownerId', value: nodeParam }] },
    )
    const assembly = stateRows[0]
    if (assembly === undefined) return []
    const assemblyEnabled = boolOf(assembly.enabled)
    const revision = String(assembly.revision ?? '')

    // ③ 连接行：按名字排（原 SQL 的 `ORDER BY c.name`）。
    const connections = await this.rowsOf<{ readonly id: unknown; readonly name: unknown; readonly enabled: unknown }>(
      CONNECTION,
      ['id', 'name', 'enabled'],
      {
        filters: [{ kind: 'oneOf', property: 'id', value: connectionIds }],
        orders: [{ property: 'name', direction: 'asc' }],
      },
    )

    // ④ 采集状态：`leftJoin`，所以「没有这行」是正常形态（等价于原 SQL 里的 `s.* IS NULL`）。
    const states = await this.rowsOf<{
      readonly connectionId: unknown
      readonly configurationRevision: unknown
      readonly nextPollAt: unknown
      readonly lastAttemptAt: unknown
      readonly lastSuccessAt: unknown
      readonly state: unknown
      readonly error: unknown
    }>(COLLECTION_STATE, [
      'connectionId', 'configurationRevision', 'nextPollAt',
      'lastAttemptAt', 'lastSuccessAt', 'state', 'error',
    ], { filters: [{ kind: 'oneOf', property: 'connectionId', value: connectionIds }] })
    const stateOf = new Map(states.map((row) => [String(row.connectionId), row]))

    const cutoff = Date.now() - STALE_MILLIS
    const views: ConnectionStatusView[] = []
    for (const connection of connections) {
      const connectionId = String(connection.id)
      const collection = stateOf.get(connectionId)
      // 「没有下一轮时刻」按 STALE 处理：采集循环没写过 next_poll_at 等于没在跑。
      // connectionId 为空的那一行等价于 leftJoin 没命中，按 WAITING 走。
      const matched = collection !== undefined
        && collection.connectionId !== null
        && collection.connectionId !== undefined
        ? collection
        : undefined
      const effective = effectiveConnectionStateOf(
        assemblyEnabled,
        boolOf(connection.enabled),
        revision,
        matched,
        cutoff,
      )
      views.push({
        connectionId,
        state: effective,
        // `ConnectionStatus` 的三个可空位在 Jackson 里**恒出键**：`null` 是
        // 「从未尝试 / 从未成功 / 无错误」的正常值，缺席则会让前端分不清
        // 「这个连接没跑过」与「后端没给这个字段」。实测同一份库上 JVM 恒出三键。
        lastAttemptAt: isoText(collection?.lastAttemptAt),
        lastSuccessAt: isoText(collection?.lastSuccessAt),
        error: nullText(collection?.error),
      })
    }
    return views
  }

  /**
   * `GET /iot/{kind}/assembly/history-page` → `{ list, total }`。
   *
   * Kotlin `propertyKey` 过滤的是 `identifier`（不是 property_id），空串按不过滤；
   * 同一条判据同时用于 count 与列表，避免 total 与行数打架。
   *
   * 右开区间（`sampledAt < to`）走 {@link lessThan}：`lte(to - 1)` 只在整数毫秒列上
   * 等价，而 PG 这列是 `timestamptz`（见 `value-predicates.ts` 文件头）。
   */
  async historyPage(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    query: {
      /** 已按 Kotlin 顺序绑定并 `Instant.parse` 过的窗口（毫秒）。 */
      startMillis?: number
      endMillis?: number
      from?: string | null
      to?: string | null
      pageNo?: number | null
      pageSize?: number | null
      propertyKey?: string | null
    },
  ): Promise<AssemblyHistoryPage> {
    // Kotlin 的求值顺序：`end`（Instant.parse）→ `start`（Instant.parse）→ 范围
    // → `pageNo`/`pageSize` 范围 → `owner()`。所以 `?from=a&pageNo=abc` 是 500
    //（`DateTimeParseException` 不属于 StatusPages 的语义分支），`?from` 合法时
    // 才轮到分页参数那句 400。
    const end = query.endMillis ?? instantMillisOf(query.to, () => Date.now())
    const start = query.startMillis ?? instantMillisOf(query.from, () => end - DEFAULT_WINDOW_MILLIS)
    requireRange(start, end)
    const pageNo = query.pageNo ?? 1
    const pageSize = query.pageSize ?? 10
    if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > 100000
      || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw platformError('validation', '分页参数无效')
    }

    const nodeParam = await this.nodeOf(kind, id, tenantId)
    // Kotlin `propertyKey?.takeIf { it.isNotBlank() }` 后**原样**比较 `identifier`：
    // 不 trim。实测 `:48099` `?propertyKey=%20abc%20` 回空列表（存的是 `abc`）。
    const property = query.propertyKey !== null && query.propertyKey !== undefined
      && !isBlankJava(query.propertyKey)
      ? query.propertyKey
      : null
    const filters: FieldFilter[] = [
      { kind: 'equals', property: 'deviceNodeId', value: nodeParam },
      { kind: 'gte', property: 'sampledAt', value: this.timeValue(start) },
      // 右开区间的另一半：`< to` 由谓词构造器给（判据层没有这一支）。
      ...(property === null ? [] : [{ kind: 'equals', property: 'identifier', value: property } as const]),
    ]
    const options: QueryOptions = {
      filters,
      where: lessThan('sampledAt', this.timeValue(end)),
    }
    const port = this.db.queries<SampleRow>(TELEMETRY, ['id', ...SAMPLE_PROPERTIES])
    const total = await port.count(options)
    // `total` 是**数字**：Kotlin `ObservationPage(val list, val total: Long)`，Jackson 序列化
    // 成 JSON number。早先这里写成 `String(total)`，实测
    // `GET /iot/{device,product}/assembly/history-page` 回 `"total":"0"` 而 JVM 回 `0`
    // —— 类型从数字变成字符串，前端 `Number(data.total)` 侥幸能算，但
    // 「`total === 0` 就隐藏分页」这类判断在严格比较下会失效。
    //
    // 与 CRUD 分页那条约定**不冲突**：`pages().page()` 的 `total` 是
    // `cast(count(*) as text)` 出来的十进制字符串（PG 的 `bigint` 精度），那是
    // 平台级分页的既有口径；本域这条走 `queries().count()`，端口给的是 `Number`。
    if (total === 0) return { list: [], total: 0 }
    const rows = await port.range({
      ...options,
      orders: [
        { property: 'sampledAt', direction: 'desc' },
        { property: 'id', direction: 'desc' },
      ],
      limit: pageSize,
      offset: (pageNo - 1) * pageSize,
    })
    return { list: rows.map((row) => observationOf(row)), total }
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
    tenantId: string | null,
    query: {
      startMillis?: number
      endMillis?: number
      from?: string | null
      to?: string | null
      propertyId?: string | null
      limit?: number | null
    },
  ): Promise<readonly Observation[]> {
    const { start, end } = this.windowOf(query, HISTORY_WINDOW_MILLIS)
    const limit = query.limit ?? DEFAULT_HISTORY_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw platformError('validation', '查询条数须为 1 至 1000')
    }
    // Kotlin：`queries.history(owner, start, end, propertyId ?: …, limit)`，其中
    // `database.owner()` 先于 `propertyId?.nodeId()` 求值 —— 实测 `?id=1&propertyId=abc`
    // 报「产品或设备不存在」，不是「资源标识不合法」。
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    // Kotlin `propertyId?.nodeId()`：**只**把 `null` 当「不筛」，空串/空白串都是
    // `toLongOrNull()` 失败 → `资源标识不合法`。修前 `cleanId()` 把空白串视为不筛，
    // 于是 `?propertyId=` 在 TS 上回全部样本、JVM 回 400。
    const propertyParam = query.propertyId === null || query.propertyId === undefined
      ? null
      : nodeIdOf(query.propertyId)
    const rows = await this.rowsOf<SampleRow>(TELEMETRY, ['id', ...SAMPLE_PROPERTIES], {
      filters: [
        { kind: 'equals', property: 'deviceNodeId', value: nodeParam },
        { kind: 'gte', property: 'sampledAt', value: this.timeValue(start.getTime()) },
        ...(propertyParam === null
          ? []
          : [{ kind: 'equals', property: 'propertyId', value: propertyParam } as const]),
      ],
      where: lessThan('sampledAt', this.timeValue(end.getTime())),
      orders: [
        { property: 'sampledAt', direction: 'desc' },
        { property: 'id', direction: 'desc' },
      ],
    })
    // `limit` 交给 `range()` 而不是 `list()`：原 SQL 的 `.limit()` 是 LIMIT 子句，
    // 在结果集上截断，而不是「取全部再切」。
    return rows.slice(0, limit).map((row) => observationOf(row))
  }

  /**
   * `GET /iot/{kind}/assembly/statistics?id=&from=&to=` → `PropertyStatistics[]`。
   *
   * **裸 SQL**：需要 `COUNT/MIN/MAX/AVG` 四个聚合 + `GROUP BY identifier`，谓词读端口
   * 只有「取哪些列 / 怎么排 / 怎么筛」，没有聚合与分组入口（`query.ts` 的
   * `computed` 只算**同一行内**的表达式，`count()` 只回一个总数）。
   *
   * 替代方案是「把窗口内所有行读回 JS 再算」，在 31 天窗口上是几十万行 —— 而
   * 这个端点的产物只有「每个点位一行」。所以保留 SQL，但两件事仍然收住：
   * 列名与表名照抄模型属性对应的物理列（同一张表、同一份命名），参数走占位符
   * （不拼串），方言差异集中在 {@link numericValueSql} 一处。
   */
  async statistics(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    query: { startMillis?: number; endMillis?: number; from?: string | null; to?: string | null },
  ): Promise<readonly PropertyStatistics[]> {
    const { start, end } = this.windowOf(query, DEFAULT_WINDOW_MILLIS)
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    const numeric = this.numericValueSql('t')
    const rows = namedResultOf<StatisticsRow>(await this.db.client().rawSql(
      `SELECT t.identifier AS identifier,`
      + ` COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END) AS counted,`
      + ` MIN(${numeric}) AS min_value, MAX(${numeric}) AS max_value, AVG(${numeric}) AS avg_value,`
      // `MIN/MAX` 先按**时刻**求极值，再转文本：直接对文本求 MIN 会依赖
      // `timestamptz::text` 的固定宽度格式（小数位数可变），排序规则与时刻
      // 只在同一时区偏移下巧合一致。转文本是给 {@link isoText} 拿回微秒真值。
      + ` CAST(MIN(t.sampled_at) AS TEXT) AS first_at, CAST(MAX(t.sampled_at) AS TEXT) AS last_at`
      + ` FROM iot_aggregate_telemetry t`
      + ` WHERE CAST(t.device_node_id AS TEXT) = ${this.placeholder(1)}`
      + ` AND t.sampled_at >= ${this.placeholder(2)} AND t.sampled_at < ${this.placeholder(3)}`
      + ` GROUP BY t.identifier ORDER BY t.identifier ASC`,
      [nodeParam, this.timeValue(start.getTime()), this.timeValue(end.getTime())],
    ))
    return rows.rows.map((row) => ({
      key: text(row.identifier),
      count: Number(row.counted ?? 0),
      // 三个统计量在这里是**普通 `number`**，不是「原样保真的数字 token」。
      //
      // 代价是整数值少一个 `.0`：Kotlin 的 `Double` 写 `20.0`，而 JS 只能写 `20`
      // （`JSON.stringify(20)` 恒是 `"20"`）。要写出 `.0` 只能把值换成
      // `JSON.rawJSON("20.0")` 那种**不透明标记**，而这个字段的类型是 `number` ——
      // 标记进去之后 `Number.isFinite(min)` 是 `false`、比较与算术全变 `NaN`，
      // 类型契约与运行时形状就此分叉，且**静默**：实测本仓 `tests/` 里
      // `expect(rows[0]?.min).toBe(10)` 当场变红，那正是「取值的一方必须知道
      // 手里是标记」的证据。
      //
      // 所以这里选「值相等、写法不同」，与 `displayConfig` 的 `1.0` vs `1` 同一类：
      // 前端 `new Date()` / `Number()` 解析后完全一致，只有逐字节对拍看得见。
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
   *
   * 同 {@link statistics}：聚合 + `GROUP BY` 让端口表达不了，保留裸 SQL。桶起点
   * 表达式里的两个常量（窗口起点、桶宽）由调用方校验后再插值 —— 它们是**数字**
   * 而不是文本，插进去不构成注入面（`Number.isInteger` 已经把非法值挡在上面）。
   */
  async bucketStatistics(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    query: {
      startMillis?: number
      endMillis?: number
      propertyId?: string | null
      from?: string | null
      to?: string | null
      /** 十进制字符串：Kotlin 这一格是 `Long?`，越 int32 仍合法（转 `number` 会丢精度）。 */
      bucketMillis?: string | null
    },
  ): Promise<readonly BucketStatistics[]> {
    // Kotlin 的顺序：`end`/`start`（Instant.parse）→ `propertyId ?: throw` →
    // `queries.bucketStatistics()` 内部「范围 → 桶宽 → owner() → propertyId.nodeId()」。
    // 所以 `?from=bad`（即使还有重复的 propertyId）先 500，`?propertyId=` 单独
    // 才报「资源标识不合法」；`?bucketMillis=abc` 是**绑定**错误、先于上述所有。
    const { start, end } = this.windowOf(query, DEFAULT_WINDOW_MILLIS)
    if (query.propertyId === null || query.propertyId === undefined) {
      throw platformError('validation', 'propertyId 不能为空')
    }
    // 顺序与 Kotlin 一致：范围 → 桶宽 → `owner()` → `propertyId.nodeId()`。
    // 实测 `:48099`：`?propertyId=abc&bucketMillis=999` 报分桶宽度；
    // `?id=1&propertyId=abc`（设备 1 存在）才轮到「资源标识不合法」。
    const bucketMillis = query.bucketMillis ?? String(MINUTE_MILLIS)
    if (!isBucketMillisInRange(bucketMillis)) {
      throw platformError('validation', '分桶宽度须在 1 秒至 24 小时之间')
    }
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    const propertyParam = nodeIdOf(query.propertyId)
    const numeric = this.numericValueSql('t')
    const epoch = this.epochMillisSql('t', 'sampled_at')
    const startMillis = start.getTime()
    const bucketWidth = Number(bucketMillis)
    const bucketExpr = `(((${epoch}) - ${startMillis}) / ${bucketWidth}) * ${bucketWidth} + ${startMillis}`
    const rows = namedResultOf<BucketRow>(await this.db.client().rawSql(
      `SELECT t.identifier AS identifier, ${bucketExpr} AS bucket_at,`
      + ` COUNT(CASE WHEN ${numeric} IS NOT NULL THEN 1 END) AS counted,`
      + ` MIN(${numeric}) AS min_value, MAX(${numeric}) AS max_value, AVG(${numeric}) AS avg_value`
      + ` FROM iot_aggregate_telemetry t`
      + ` WHERE CAST(t.device_node_id AS TEXT) = ${this.placeholder(1)}`
      + ` AND CAST(t.property_id AS TEXT) = ${this.placeholder(2)}`
      + ` AND t.sampled_at >= ${this.placeholder(3)} AND t.sampled_at < ${this.placeholder(4)}`
      + ` GROUP BY t.identifier, ${bucketExpr} ORDER BY ${bucketExpr} ASC`,
      [
        nodeParam,
        propertyParam,
        this.timeValue(startMillis),
        this.timeValue(end.getTime()),
      ],
    ))
    return rows.rows.map((row) => ({
      key: text(row.identifier),
      bucketAt: Number(row.bucket_at ?? 0),
      count: Number(row.counted ?? 0),
      // 同 {@link statistics}：普通 `number`（`.0` 那一位 JS 写不出来，已知偏离）。
      ...(numberOrNull(row.min_value) === null ? {} : { min: numberOrNull(row.min_value)! }),
      ...(numberOrNull(row.max_value) === null ? {} : { max: numberOrNull(row.max_value)! }),
      ...(numberOrNull(row.avg_value) === null ? {} : { average: numberOrNull(row.avg_value)! }),
    }))
  }

  /** `GET /iot/{kind}/assembly/events?id=&after=` → `AssemblyEventView[]`。 */
  async events(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    after?: string | null,
  ): Promise<readonly AssemblyEventView[]> {
    // Kotlin 的顺序是 `database.owner()` 先于 `after.toLongOrNull()` ——
    // 实测 `?id=abc&after=abc` 报「产品或设备标识不合法」，不是游标错误。
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    const cursor = eventCursorOf(after)
    // 上限必须下推成 SQL LIMIT。`list()` + `slice()` 虽然后果看似相同，却会先把游标
    // 之后的所有事件读回进程，事件积压时内存随积压量增长；SSE 每秒轮询一次，这个
    // 放大还会持续发生。端口能表达固定上限，因此这里用 `range()`，不再在 JS 里截断。
    const rows = await this.db.queries<EventRow>(EVENT, [
      'id', 'interactionKey', 'source', 'sourceChannel', 'sourceTime', 'receivedAt', 'data',
    ]).range({
      filters: [
        { kind: 'equals', property: 'deviceNodeId', value: nodeParam },
      ],
      // 游标是**严格大于**：`>= cursor` 会把游标那条反复返回，`after=<最后一条>`
      // 的轮询永远推不动。谓词构造器给 `<` / `>`（见 `value-predicates.ts`）。
      // 传十进制字符串：两方言都能按 bigint 列的 affinity 解析，不用 PG 专有的 `::bigint`。
      where: greaterThan('id', cursor),
      orders: [{ property: 'id', direction: 'asc' }],
      limit: EVENT_LIMIT,
    })
    return rows.map((row) => ({
      id: text(row.id),
      key: text(row.interactionKey),
      source: text(row.source),
      ...(row.sourceChannel === null || row.sourceChannel === undefined
        ? {}
        : { sourceChannel: text(row.sourceChannel) }),
      // 同 `observationOf`：`ObservedEvent.sourceTime: Instant?` 在 Jackson 里恒出键。
      sourceTime: isoText(row.sourceTime),
      receivedAt: isoText(row.receivedAt) ?? '',
      data: jsonValue(row.data),
    }))
  }

  /** `GET /iot/{kind}/assembly/operations?id=` → `OperationRecord[]`。 */
  async operations(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
  ): Promise<readonly OperationRecord[]> {
    const nodeParam = await this.nodeOf(kind, id, tenantId)
    const rows = await this.rowsOf<OperationRow>(OPERATION, [
      'id', 'requestKey', 'kind', 'interactionKey', 'state', 'input', 'result', 'createdAt', 'completedAt',
    ], {
      filters: [{ kind: 'equals', property: 'deviceNodeId', value: nodeParam }],
      orders: [{ property: 'createdAt', direction: 'desc' }],
    })
    return rows.slice(0, OPERATION_LIMIT).map((row) => ({
      id: text(row.id),
      requestKey: text(row.requestKey),
      kind: text(row.kind),
      key: text(row.interactionKey),
      state: text(row.state),
      input: jsonValue(row.input),
      result: jsonValue(row.result),
      createdAt: isoText(row.createdAt) ?? '',
      // `DeviceOperationRecord.completedAt: Instant?` 恒出键（未完成时是 `null`）。
      completedAt: isoText(row.completedAt),
    }))
  }

  /**
   * 统计/历史共用窗口：优先用路由层已经绑定并 parse 过的毫秒值（顺序与 Kotlin 一致），
   * 只在直接调用（测试 / 进程内调用）时退回 `from`/`to` 文本解析。
   *
   * 时间文本走 JDK `Instant.parse` 的判据（`@zjarlin/platform-wire/backend`），
   * 解析失败时抛**普通 `Error`** —— Kotlin 那边是 `DateTimeParseException`，
   * 不属于 `StatusPages` 的语义分支，落到 `Throwable` 分支成为 500 信封
   *（`服务器内部错误`），不是 400 的「查询范围须…」。修前这里用 `new Date()`，
   * 于是 `?from=2026-12-01`（无时区）在 TS 上安静通过、JVM 回 500。
   */
  private windowOf(
    query: { readonly startMillis?: number; readonly endMillis?: number; readonly from?: string | null; readonly to?: string | null },
    defaultWindowMillis: number,
  ): { readonly start: Date; readonly end: Date } {
    const end = query.endMillis ?? instantMillisOf(query.to, () => Date.now())
    const start = query.startMillis ?? instantMillisOf(query.from, () => end - defaultWindowMillis)
    requireRange(start, end)
    return { start: new Date(start), end: new Date(end) }
  }

  /** 入口校验（资产存在性 + 归档 + 租户）→ 图节点 id（已绑成精确字符串）。 */
  private async nodeOf(kind: 'device' | 'product', id: string, tenantId: string | null): Promise<string> {
    return bindId(await this.views.ownerNodeId(kind, id, tenantId)) ?? ''
  }

  /**
   * 一条读：`queries(模型名, 属性名)` 的 `list()`。
   *
   * 收成一个方法只为让调用点只写判据：属性名与模型名的口径、投影里 `bigint` 的
   * `cast(… as text)` 都由端口给（见 `tgm-ext/backend/query.ts`），调用点不再出现
   * 一个列名或一句手写 cast。
   */
  private async rowsOf<Row>(
    model: string,
    properties: readonly string[],
    options: QueryOptions = {},
  ): Promise<readonly Row[]> {
    return await this.db.queries<Row>(model, properties).list(options)
  }

  /** 这批节点里**未归档**的那些 id（`innerJoin iot_node … archived = false`）。 */
  private async unarchivedNodeIds(ids: readonly string[]): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set()
    const rows = await this.rowsOf<{ readonly id: unknown }>(NODE, ['id'], {
      filters: [{ kind: 'oneOf', property: 'id', value: ids }],
      where: (table) => (table.archived as { eq(value: unknown): unknown }).eq(false) as never,
    })
    return new Set(rows.map((row) => String(row.id)))
  }

  /**
   * 第 `index`（从 1 开始）个占位符。
   *
   * 裸 SQL 的两条聚合语句要自己数占位符：PG 是 `$1`，sql.js 是 `?`。手写会得到
   * 「换个方言全是语法错」——`namedResultOf(await db.client().rawSql())` 直通驱动、不做风格转换。
   */
  private placeholder(index: number): string {
    return this.db.dialect() === 'postgres' ? `$${index}` : '?'
  }

  /** Kotlin `Connection.numericValueSql`：仅数值 JSON 参与 min/max/avg。 */
  private numericValueSql(alias: string): string {
    if (this.db.dialect() === 'sqlite') {
      return `CASE WHEN json_valid(${alias}.value) AND json_type(${alias}.value) IN ('integer','real') `
        + `THEN CAST(json_extract(${alias}.value,'$') AS REAL) END`
    }
    return `CASE WHEN jsonb_typeof(${alias}.value)='number' THEN (${alias}.value #>> '{}')::double precision END`
  }

  /** Kotlin `Connection.epochMillisSql`：`bucket_at` 用 UTC 毫秒，跨方言一致。 */
  private epochMillisSql(alias: string, column: string): string {
    const value = `${alias}.${column}`
    if (this.db.dialect() === 'sqlite') {
      return `CASE WHEN typeof(${value})='text' THEN CAST(ROUND((julianday(${value}) - 2440587.5) * 86400000) AS INTEGER) `
        + `ELSE CAST(${value} AS INTEGER) END`
    }
    return `(extract(epoch from ${value}) * 1000)::bigint`
  }

  /** PG 用 ISO 字符串、sql.js 用整数毫秒，与两种方言的列物理类型对齐。 */
  private timeValue(millis: number): string | number {
    return this.db.dialect() === 'sqlite' ? millis : new Date(millis).toISOString()
  }
}

/**
 * 事件 id 是 bigint 雪花号，游标必须保留十进制字符串。
 *
 * 修前 `Number(after)` 之后又要求 `Number.isSafeInteger`：19 位 id 超过 2^53，
 * 任何合法游标都被判成无效，SSE 从第一条事件之后开始 400 并关流。
 *
 * 判据照抄冻结 Kotlin（`TelemetryQueries.events`）：
 *
 * ```kotlin
 * val cursor = after?.let { requireNotNull(it.toLongOrNull()) { "事件游标无效" } } ?: 0
 * require(cursor >= 0 && limit in 1..1000) { "事件查询参数无效" }
 * ```
 *
 * 所以：
 *
 * | `after` | JVM |
 * | --- | --- |
 * | 缺省 | 0 |
 * | `+5` / `-0` / `007` | 合法（`toLongOrNull` 认符号与前导零） |
 * | `-1` | 解析成功但 `< 0` → `事件查询参数无效` |
 * | `` / `%205`（前后空格）/ `1.5` / `abc` / 越 int64 | `事件游标无效` |
 *
 * **不做 trim**：`%205`（前导空格）实测是 `事件游标无效`；修前 `trim()` 会把它
 * 收成合法游标。
 */
function eventCursorOf(after: string | null | undefined): string {
  if (after === null || after === undefined) return '0'
  const parsed = javaLongOrNullOf(after)
  if (parsed === null) throw platformError('validation', '事件游标无效')
  if (BigInt(parsed) < 0n) throw platformError('validation', '事件查询参数无效')
  return parsed
}

// ------------------------------------------------------------------ 行形状

/**
 * `iot_aggregate_latest` / `iot_aggregate_telemetry` 的一行。
 *
 * 键名是**模型属性名**（`queries()` 的口径）。`id` 只有 telemetry 有
 * （`latest` 把 `propertyId` 当 id 用，见 {@link observationOf} 的第二个参数）。
 */
interface SampleRow {
  readonly id?: unknown
  readonly sampledAt: unknown
  readonly propertyId: unknown
  readonly identifier: unknown
  readonly value: unknown
  readonly rawValue: unknown
  readonly quality: unknown
  readonly sourceTime: unknown
  readonly error: unknown
}

interface EventRow {
  readonly id: unknown
  readonly interactionKey: unknown
  readonly source: unknown
  readonly sourceChannel: unknown
  readonly sourceTime: unknown
  readonly receivedAt: unknown
  readonly data: unknown
}

interface OperationRow {
  readonly id: unknown
  readonly requestKey: unknown
  readonly kind: unknown
  readonly interactionKey: unknown
  readonly state: unknown
  readonly input: unknown
  readonly result: unknown
  readonly createdAt: unknown
  readonly completedAt: unknown
}

/** 两条聚合语句的行（键名是下面 SQL 里的 `AS` 别名）。 */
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

/**
 * Kotlin `String.isBlank()` 的等价物（`Character.isWhitespace` 逐 `char` 判）。
 *
 * 只用于「`component` 是否为空」，与 `trim()` 的差别在**是否改变比较值**：
 * Kotlin 判空后仍拿原文与 `"core"` / `${key}.${instanceKey}` 精确比较，
 * 所以 `" core "` 不是 core、也不是任何组件槽位。
 */
function isBlankJava(value: string): boolean {
  if (value.length === 0) return true
  for (const char of value) {
    if (!isJavaWhitespace(char.codePointAt(0) ?? 0)) return false
  }
  return true
}

/**
 * `Character.isWhitespace(int)` 的等价物。
 *
 * 判据（JDK 21 文档原文）：是 Unicode 的 SPACE_SEPARATOR / LINE_SEPARATOR /
 * PARAGRAPH_SEPARATOR，但**不含**非换行空格 `U+00A0` / `U+2007` / `U+202F`；
 * 另加 `\t` `\n` `\u000B` `\f` `\r` 与 `U+001C`–`U+001F`。
 * 用码位判断而不是 `\s`：JS 的 `\s` 会把 `U+00A0` 当空白，而 JVM 不会 ——
 * `"\u00A0".isBlank()` 在 Kotlin 里是 **false**。
 */
function isJavaWhitespace(code: number): boolean {
  if (code === 0x09 || code === 0x0A || code === 0x0B || code === 0x0C || code === 0x0D) return true
  if (code >= 0x1C && code <= 0x1F) return true
  if (code === 0x20 || code === 0x1680 || code === 0x205F || code === 0x3000) return true
  if (code >= 0x2000 && code <= 0x200A) return true
  return code === 0x2028 || code === 0x2029
}

/**
 * `Instant.parse` 文本 → 毫秒；缺省时用 `fallback`（`to = now` / `from = to - 窗口`）。
 *
 * 失败抛**普通 `Error`**：Kotlin 侧是 `DateTimeParseException`，不属于
 * `StatusPages` 的语义分支，最终是 500 信封。
 */
function instantMillisOf(text: string | null | undefined, fallback: () => number): number {
  if (text === null || text === undefined) return fallback()
  const millis = instantMillisOrNull(text)
  if (millis === null) throw new Error('Instant.parse 失败')
  return millis
}

/** `require(from < to && Duration.between(from, to) <= Duration.ofDays(31))`。 */
function requireRange(start: number, end: number): void {
  if (!(start < end) || end - start > MAX_WINDOW_MILLIS) {
    throw platformError('validation', '查询范围须大于零且不超过 31 天')
  }
}

/**
 * `String.nodeId()`（`AssemblyDatabase.kt`）：`toLongOrNull() ?: throw "资源标识不合法"`。
 *
 * 返回十进制字符串（19 位节点号过 `Number()` 会丢精度）。`+5` 在 `toLongOrNull()`
 * 里是**合法**的（实测 `?propertyId=%2B5` 回 200）；空串、空白串、`abc` 都是 400。
 */
function nodeIdOf(text: string): string {
  const parsed = javaLongOrNullOf(text)
  if (parsed === null) throw platformError('validation', '资源标识不合法')
  return parsed
}

/**
 * `bucketMillis` 是 Kotlin `Long?`，范围判据是 `1000..86_400_000`。
 *
 * 用 `BigInt` 比较：`9223372036854775807` 绑定合法、只是超范围（实测 JVM 回
 * 「分桶宽度须…」），而 `9223372036854775808` 在绑定期就是 400。
 */
function isBucketMillisInRange(text: string): boolean {
  const value = BigInt(text)
  return value >= 1000n && value <= BigInt(DAY_MILLIS)
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * 一行样本 → `Observation`。
 *
 * `id` 缺省时取 `propertyId`：`iot_aggregate_latest` 的主键就是 `property_id`，
 * 原 SQL 也是 `CAST(l.propertyId AS TEXT) AS id` 再加一列同名值。
 */
function observationOf(row: SampleRow, fallbackId?: string): Observation {
  const sourceTime = epochMillisOf(row.sourceTime)
  const propertyId = text(row.propertyId)
  return {
    id: row.id === undefined ? (fallbackId ?? propertyId) : text(row.id),
    sampledAt: isoText(row.sampledAt) ?? '',
    sample: {
      propertyId,
      key: text(row.identifier),
      value: jsonValue(row.value),
      rawValue: jsonValue(row.rawValue),
      quality: text(row.quality),
      // 键集是契约的一部分：Kotlin `PropertySample` 的 `sourceTimeMillis: Long?`
      // 与 `error: String?` 在 Jackson 里**恒出键**、无值时是 `null`。早先这里
      // 写成「有值才出键」，于是最常见的「采集正常、无错误」那一行反而少两个键
      //（`sourceTimeMillis` 在没有源时间戳时也缺）—— 形状看起来对、键集错。
      // 实测（`wt_tele_probe` 同一份库，JVM `:48271` / TS `:48262`）：
      // `latest` 上 3 行里 2 行少 `error`、3 行少 `sourceTimeMillis`。
      sourceTimeMillis: sourceTime,
      error: nullText(row.error),
    },
  }
}

/**
 * 任意方言的时间列 → **`Instant.toString()` 形状**（不是 `toISOString()`）。
 *
 * 两处差别都是信息问题：整秒时 JDK 不给 `.000`；库里有微秒时 JDK 给 6 位而
 * `Date` 只有毫秒。判据与格式化都在 `shared/instant-text.ts`，前端用同一份。
 */
function isoText(value: unknown): string | null {
  return instantText(value)
}

/**
 * JSONB 原文 / sql.js TEXT → 对象，**数字按原文 token 保留**。
 *
 * 只 `JSON.parse` 会让 19 位整数被舍到附近另一个数（`9223372036854775807` →
 * `9223372036854776000`），而 Kotlin 侧（Jackson 读 `jsonb`）是原样搬运的。
 * 那不是格式差异，是值错 —— 一条点位值、一次写入的入参都可能落在这上面。
 *
 * 走 `shared/json-fidelity.ts`：它把每个数字 token 换成 `JSON.rawJSON` 标记，
 * 序列化时原样写回。**前提是读侧已把这一列投影成文本**（`readAs: 'text'`），
 * 驱动若先把 `jsonb` 解析成 JS 对象，原文就已经没了、补不回来。
 */
function jsonValue(value: unknown): unknown {
  return parseJsonPreservingNumbers(value)
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function nullText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}
