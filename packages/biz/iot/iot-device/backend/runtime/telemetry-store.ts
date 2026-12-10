/**
 * 纯 TS worker 的写侧：采集样本落库 + 操作记录领单/回写。
 *
 * 与 Kotlin `TelemetryStore` 对齐的口径：
 * - 写入前复核装配的 `revision + enabled`，改版后旧任务采到的值不再落库；
 * - **latest 每条都写**（实时画面不能因历史压缩而滞后）；**history 按点位的
 *   `historyPrecision` 做线性拟合压缩**（白皮书 §5.2.5），未设精度的点位逐点写；
 * - 采集状态按「有没有读到东西」分 RUNNING / DEGRADED / ERROR；
 * - 操作记录用 `PENDING → RUNNING → SUCCEEDED|FAILED`。领取时写入执行令牌，
 *   终态只允许当前令牌写回；新选主任期把遗留的 RUNNING 收口为 `INTERRUPTED`，
 *   **不会**自动重放已可能产生设备副作用的指令。
 *
 * 跨方言：PG 用 `?::jsonb` + ISO 时间，SQLite 用裸 `?` + 毫秒整数。
 */
import { randomUUID } from 'node:crypto'
import type { Db, OrmSession } from '@zjarlin/grm-db/backend'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
import type { AssemblyView, PropertySample } from '../../shared/assembly.ts'
import { HistoryCompressionBuffer } from './history-compression-buffer.ts'
import { emitObservedEventCommitted, emitTelemetrySampleEvent } from './telemetry-event-bus.ts'

export interface ActiveAssembly {
  readonly nodeId: string
  readonly deviceId: string
  /** 设备节点租户的十进制文本；19 位编号在这里不能经过 JS number。 */
  readonly tenantId: string | null
  readonly revision: string
}

export interface CollectionCheckpoint {
  readonly connectionId: string
  readonly nextPollAt: number
  readonly failures: number
}

export interface ClaimedOperation {
  readonly id: string
  readonly nodeId: string
  readonly deviceId: string
  /** 设备节点租户的十进制文本；写指令执行要按同一租户解析装配视图。 */
  readonly tenantId: string | null
  readonly kind: string
  readonly key: string
  readonly revision: string
  readonly input: unknown
  /**
   * 本次领取的执行令牌。终态写回必须带上它：另一任期的执行者不能覆盖
   * 这一条的结果，本执行者也不能覆盖接手者的结果。
   */
  readonly executionToken: string
}

/** 一条已提交事件；字段来自同一事务的守卫行与 INSERT RETURNING。 */
export interface AppendObservedEventResult {
  readonly eventId: string
  readonly nodeId: string
  readonly deviceId: string
  readonly tenantId: string | null
  readonly key: string
  readonly source: string
  /** MQTT 实际命中的主题；OPC UA 与旧事件不携带该键。 */
  readonly sourceChannel?: string
  readonly sourceTimeMillis: number | null
  readonly receivedAtMillis: number
  readonly data: unknown
}

/**
 * 本 store 要的连接面：`dialect()`（时间与 JSONB 参数的方言分支）、`query()`
 * （池上的参数化读写）、`transaction()`（同一条连接上的会话）。
 *
 * 直接取 `tgm-ext` 的 `Db` 三项，不经 `ts-grm-ext` 的垫片：采集/指令循环的语句
 * 本来就全是裸 SQL（`INSERT … ON CONFLICT`、`iot_ensure_aggregate_partition()`
 * 这类端口表达不了的形状），套一层 `EntityManager` 只是多一次转手。
 *
 * 事务回调拿到的是 {@link OrmSession}：它的 `query()` 落在**同一条**连接上，
 * 所以写进去的行在同一事务里读得回来（池上另开一条连接会看不到未提交的行）。
 */
export interface OperationDb extends Pick<Db, 'dialect' | 'query' | 'transaction'> {}

/** 进程内已发总线的投递键上限；只折叠重复确认，不承担持久派发状态。 */
const OBSERVED_BUS_DELIVERY_LIMIT = 4096

export class RuntimeTelemetryStore {
  /**
   * 历史压缩缓冲：**单实例跨设备共用**。
   *
   * 线性拟合必须看到后续点才能判断中间点可否丢弃，所以每个变量要留住「上一个
   * 已提交锚点以来的待定点」。键带 `nodeId:` 前缀，避免同名点位跨设备串味 ——
   * 少了前缀，A 设备的 `temp` 会把 B 设备 `temp` 的锚点当基线用。
   */
  private readonly historyBuffer = new HistoryCompressionBuffer<PropertySample>({
    // 采样自带 `sourceTimeMillis`；缺省时退到「现在」，与 Kotlin 一致。
    timestamp: (sample) => sample.sourceTimeMillis ?? Date.now(),
    // 只有数值参与拟合；`null`/非数值点由缓冲自己按「不可拟合」处理并原样保留。
    value: (sample) => (typeof sample.value === 'number' && Number.isFinite(sample.value) ? sample.value : null),
  })

  /**
   * 本实例已经向总线发过的逻辑投递键。
   *
   * 冲突读回仍要返回 `eventId`，供调用方确认落库；但同一行不能因为调用方重试
   * 或另一实例先插入而再次触发规则。缓存按插入顺序淘汰，不承担跨进程去重。
   */
  private readonly emittedObservedDeliveries = new Set<string>()

  constructor(private readonly db: OperationDb) {}

  /**
   * 按变量的历史保存精度压缩本批采样。
   *
   * 返回的是「本批该写进历史表的点」，**不是**本批全部采样：段内中间点已由拟合
   * 证明落在容差内，写它们只是白占磁盘。latest 表不看这个结果（实时不能滞后）。
   */
  private compressHistory(view: AssemblyView, samples: readonly PropertySample[]): readonly PropertySample[] {
    const precision = new Map(
      view.configuration.properties.map((property) => [property.key, property.historyPrecision] as const),
    )
    return samples.flatMap((sample) =>
      this.historyBuffer.accept(`${view.nodeId}:${sample.key}`, sample, precision.get(sample.key)))
  }

  /**
   * 提交某装配视图的全部待定点，返回应补写历史的点。
   *
   * 调用时机：采集任务结束或装配改版时（`CollectionWorker` 里）。不调它的话，
   * 缓冲里最后一小段永远留在内存里 —— 进程重启就丢，而丢的恰好是「设备离线前
   * 最后一段」，正是排查故障时最想看的那段。
   */
  flushHistory(view: Pick<AssemblyView, 'nodeId'>): readonly PropertySample[] {
    return this.historyBuffer.flushView(view.nodeId).map(([, sample]) => sample)
  }

  /**
   * 提交静默超时的待定点，返回应补写历史的点。
   *
   * 设备停发后不会再来新采样，`accept()` 里的静默判定也就再没有机会执行；
   * 采集循环要周期性调它，否则尾部样本永远不落盘。
   */
  flushExpired(view: Pick<AssemblyView, 'nodeId'>, nowMillis: number): readonly PropertySample[] {
    return this.historyBuffer.flushExpired(view.nodeId, nowMillis).map(([, sample]) => sample)
  }

  /**
   * 选主任期开始时收口上一任期遗留的在途指令。
   *
   * 这些指令已经领过单，设备侧可能已经收到写或方法调用。把它们直接排回
   * `PENDING` 会让新任期再下发一次，而现场不知道第一次是否成功。因此这里
   * **不**重放：只把仍为 `RUNNING` 的行落成明确的 `INTERRUPTED` 终态，
   * 保留执行令牌与最后一次结果，供人工确认设备状态。
   *
   * 本实例已经持有选主锁，原执行者不应再向设备写，因此这里直接收口；
   * 收口不等于可以重试，现场是否生效需要人工核对。
   */
  async interruptRunning(): Promise<number> {
    const completedAt = this.isSqlite ? '?' : 'now()'
    const params: unknown[] = ['INTERRUPTED', JSON.stringify({
      state: 'INTERRUPTED',
      error: '执行进程中断，设备侧是否生效无法确认，未自动重试',
    })]
    if (this.isSqlite) params.push(Date.now())
    params.push('RUNNING')
    const result = await this.db.query(this.sql(
      `UPDATE iot_operation SET state = ?, result = ${this.jsonParam()}, completed_at = ${completedAt} `
      + `WHERE state = ?`,
    ), params)
    return result.rowCount
  }

  /** `TelemetryStore.active()`：只看设备装配，且 enabled + 未归档。 */
  async active(): Promise<readonly ActiveAssembly[]> {
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(n.id AS TEXT) AS node_id, CAST(n.source_id AS TEXT) AS device_id, `
      + `CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(s.revision AS TEXT) AS revision `
      + `FROM iot_node n JOIN iot_assembly_state s ON s.owner_id = n.id `
      + `WHERE n.kind = ? AND n.archived = ? AND s.enabled = ? ORDER BY n.id`,
    ), ['DEVICE', this.bool(false), this.bool(true)])
    return rows.rows.map((row) => ({
      nodeId: text(row.node_id),
      deviceId: text(row.device_id),
      tenantId: textOrNull(row.tenant_id),
      revision: text(row.revision) || '0',
    }))
  }

  /** `TelemetryStore.checkpoints()`：只认当前 revision，改版后从头开始。 */
  async checkpoints(nodeId: string, revision: string): Promise<ReadonlyMap<string, CollectionCheckpoint>> {
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(connection_id AS TEXT) AS connection_id, next_poll_at, failures `
      + `FROM iot_connection_collection_state `
      + `WHERE CAST(device_node_id AS TEXT) = ? AND CAST(configuration_revision AS TEXT) = ?`,
    ), [nodeId, revision])
    return new Map(rows.rows.map((row) => [text(row.connection_id), {
      connectionId: text(row.connection_id),
      nextPollAt: epochMillis(row.next_poll_at) ?? Date.now(),
      failures: Number(row.failures ?? 0),
    }]))
  }

  /**
   * `TelemetryStore.append()`：revision 守卫 + history/latest/状态三张表同事务。
   * 返回 false 表示装配已改版或停用，调用方应结束这条采集任务。
   *
   * 守卫查询顺带取回 `tenant_id` 的十进制文本：事件要在事务提交后携带租户，
   * 而 19 位编号在 SQLite 驱动里读成 JS number 会先舍入。返回值只在
   * `accepted` 为真时带租户，守卫失败时事件绝不能发出。
   */
  async append(
    view: AssemblyView,
    connectionId: string,
    samples: readonly PropertySample[],
    nextPollAt: number,
    failures: number,
    connectionError?: string,
    /**
     * 「现在」的注入点。缺省真实时钟；用例与重放场景需要能推进时间，
     * 否则静默超时这条分支只能靠 `await sleep(5 分钟)` 测 —— 实际上就是没测。
     */
    nowMillis: number = Date.now(),
  ): Promise<boolean> {
    // 和历史压缩缓冲交互**必须在事务之前**：`accept()` 是有状态的（推进锚点、
    // 清待定队列），放事务里的话，回滚不会把缓冲状态退回去 —— 数据没写进去，
    // 但对应的采样已经被缓冲「吃掉」了，等于静默丢点。
    //
    // 代价是：若下面 revision 守卫失败（装配刚好改版），这批采样已经进了缓冲。
    // 与 Kotlin 同一取舍，且改版路径上会调 `flushHistory()` 把缓冲清空，
    // 所以残留不会跨版本累积。
    const retained = this.compressHistory(view, samples)
    // 静默超时也强制提交：设备停发且不再来新采样时，尾部点不能一直留在内存里。
    const expired = this.flushExpired(view, nowMillis)

    const outcome = await this.db.transaction(async (session): Promise<{
      readonly accepted: boolean
      readonly tenantId: string | null
      readonly dispatchId: string | null
    }> => {
      // PG 默认 READ COMMITTED：守卫 SELECT 与后续写入之间，装配改版或设备归档事务
      // 可能提交。`FOR UPDATE OF s, n` 同时锁住装配状态与设备节点，使二者都要等本
      // 事务提交；只锁 `s` 挡不住归档 —— 设备删除先改 `iot_device`，再由触发器把
      // `iot_node.archived` 置真，不经过装配状态行。SQLite 的写事务本身串行。
      const current = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id `
        + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`
        + (this.isSqlite ? '' : ' FOR UPDATE OF s, n'),
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)])
      if (current.rows.length === 0) return { accepted: false, tenantId: null, dispatchId: null }

      const now = this.timeValue(nowMillis)
      // 历史表只写压缩后的点（本批保留点 + 静默超时补交的尾部点）。
      const history = [...retained, ...expired]
      if (history.length > 0 && !this.isSqlite) {
        await session.query(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [now])
      }
      for (const sample of history) {
        await session.query(this.sql(
          `INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,`
          + `identifier,value,raw_value,quality,source_time,error,tenant_id) `
          + `VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?,(SELECT tenant_id FROM iot_node WHERE id = ?))`,
        ), [
          now, this.id(sample.propertyId), this.id(view.nodeId), view.revision, sample.key,
          JSON.stringify(sample.value ?? null), JSON.stringify(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
            ? null
            : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
          this.id(view.nodeId),
        ])
      }

      // 最新值表按**全部采样**写，不看压缩结果：实时画面不能因为历史压缩而滞后，
      // 否则点位的实时值会「跳着变」，误操作风险比多写几行历史大得多。
      for (const sample of samples) {
        await session.query(this.sql(
          `INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,`
          + `quality,source_time,error) VALUES (?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?) `
          + `ON CONFLICT(property_id) DO UPDATE SET sampled_at = EXCLUDED.sampled_at, `
          + `identifier = EXCLUDED.identifier, value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, `
          + `quality = EXCLUDED.quality, source_time = EXCLUDED.source_time, error = EXCLUDED.error `
          + `WHERE iot_aggregate_latest.sampled_at <= EXCLUDED.sampled_at`,
        ), [
          this.id(sample.propertyId), this.id(view.nodeId), now, sample.key,
          JSON.stringify(sample.value ?? null), JSON.stringify(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
            ? null
            : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
        ])
      }

      const healthy = samples.filter((sample) => sample.quality === 'OK').length
      const firstBad = samples.find((sample) => sample.quality !== 'OK')
      const error = connectionError ?? (firstBad === undefined ? undefined : firstBad.error ?? firstBad.quality)
      const qualities = new Set(samples.map(sample => sample.quality))
      const state = healthy > 0 ? (healthy === samples.length && !connectionError ? 'RUNNING' : 'DEGRADED')
        : samples.length === 0 && !connectionError ? 'NO_DATA'
        : qualities.size === 1 && firstBad && ['PLC_INIT_FAILED', 'PLC_NO_DATA', 'PLC_READ_FAILED', 'CONNECT_FAILED',
          'CONNECTION_LOST', 'TIMEOUT', 'NO_DATA', 'INVALID_ADDRESS', 'DEVICE_ERROR', 'PROTOCOL_ERROR'].includes(firstBad.quality)
          ? firstBad.quality : 'ERROR'
      await session.query(this.sql(
        `INSERT INTO iot_connection_collection_state(device_node_id,connection_id,configuration_revision,`
        + `last_attempt_at,last_success_at,next_poll_at,failures,state,error) `
        + `VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(device_node_id,connection_id) DO UPDATE SET `
        + `configuration_revision = EXCLUDED.configuration_revision, `
        + `last_attempt_at = EXCLUDED.last_attempt_at, `
        + `last_success_at = COALESCE(EXCLUDED.last_success_at, iot_connection_collection_state.last_success_at), `
        + `next_poll_at = EXCLUDED.next_poll_at, failures = EXCLUDED.failures, `
        + `state = EXCLUDED.state, error = EXCLUDED.error`,
      ), [
        this.id(view.nodeId), this.id(connectionId), view.revision, now,
        healthy > 0 ? now : null, this.timeValue(nextPollAt), failures, state, clip(error),
      ])
      const identifiers = [...new Set(samples.map((sample) => sample.key))]
      if (identifiers.length === 0) {
        return {
          accepted: true,
          tenantId: textOrNull(current.rows[0]?.tenant_id),
          dispatchId: null,
        }
      }
      // 派发头与 latest / history 同一事务：进程在提交后、发总线前退出时，补扫
      // 仍能从这里恢复。样本快照必须落在派发头里，不能恢复时再读 latest，否则
      // 会把后续批次的新值冒充成本批事件。
      const inserted = await session.query<Record<string, unknown>>(this.sql(
        `INSERT INTO iot_rule_telemetry_dispatch(device_node_id,device_id,tenant_id,identifiers,samples,at_millis) `
        + `VALUES (?,?,?,${this.jsonParam()},${this.jsonParam()},?) RETURNING CAST(id AS TEXT) AS id`,
      ), [
        this.id(view.nodeId),
        view.owner?.kind === 'DEVICE' ? this.id(view.owner.id) : null,
        textOrNull(current.rows[0]?.tenant_id),
        stringifyTelemetryDispatchJson(identifiers),
        stringifyTelemetryDispatchJson(samples.map((sample) => ({
          identifier: sample.key,
          value: sample.value ?? null,
          quality: sample.quality,
          sourceTimeMillis: sample.sourceTimeMillis ?? null,
          error: sample.error ?? null,
        }))),
        nowMillis,
      ])
      return {
        accepted: true,
        tenantId: textOrNull(current.rows[0]?.tenant_id),
        dispatchId: textOrNull(inserted.rows[0]?.id),
      }
    })
    // 只在事务提交成功后发事件：revision 守卫失败时这批采样根本没落库，不能触发规则。
    // 持久派发头已经负责崩溃恢复，进程内总线只做即时唤醒。
    if (outcome.accepted) {
      const identifiers = [...new Set(samples.map((sample) => sample.key))]
      if (identifiers.length > 0) {
        emitTelemetrySampleEvent({
          ...(outcome.dispatchId === null ? {} : { dispatchId: outcome.dispatchId }),
          nodeId: view.nodeId,
          deviceId: view.owner?.kind === 'DEVICE' ? view.owner.id : '',
          tenantId: outcome.tenantId,
          identifiers,
          atMillis: nowMillis,
        })
      }
    }
    return outcome.accepted
  }

  /**
   * 写入一条协议原生事件。
   *
   * 守卫与 `append()` 同口径：装配仍在同一 `revision`、`enabled` 为真、设备节点
   * 未归档。订阅回调是异步的，取消与改版之间必然有一段在途窗口，迟到的回调
   * 不能写进新装配的事件流。
   *
   * `source_time` 取协议给的时间；缺失时留 NULL，不拿接收时间顶替 —— 两者语义
   * 不同，混用会让「设备离线期间补发的事件」看起来像刚发生。`received_at` 由
   * 数据库默认值填，避免客户端时钟影响游标之外的排序；这里用 `RETURNING` 读回，
   * 使“已提交”事件携带的是数据库时间而不是进程时间。
   *
   * 跨方言：SQLite 的 `data` 是 TEXT、时间是毫秒整数；PG 的 `data` 是 JSONB、
   * 时间是 `timestamptz`。bigint 主键由数据库 IDENTITY/AUTOINCREMENT 生成，
   * 这里不传 `id`，返回时也不把 19 位号转 Number。
   *
   * 返回值在守卫失败时为 `null`；成功时只在事务提交后才会由调用方发出总线事件，
   * 因此下游规则看不到回滚行。`payload` 是写入前的原值，用于规则事实；它不是
   * JSON 文本，19 位整数原文由 {@link stringifyEventData} 负责落库保真。
   *
   * `deliveryKey` 是一次逻辑事件的稳定身份。插入命中同一 `(设备节点, 键)` 时
   * 不新增行，读回既有 `id` 与 `received_at`；确认丢失后的重试因此仍只产生一个
   * 规则消费编号。
   */
  async appendObservedEvent(
    view: Pick<AssemblyView, 'nodeId' | 'revision'>,
    event: {
      readonly key: string
      readonly source: string
      readonly data: unknown
      readonly sourceTimeMillis?: number | null
      /** MQTT 实际命中的主题；OPC UA 与条件事件不传。 */
      readonly sourceChannel?: string
      /** 一次逻辑事件在 worker 内生成，所有数据库重试复用同一个值。 */
      readonly deliveryKey: string
    },
  ): Promise<AppendObservedEventResult | null> {
    const outcome = await this.db.transaction(async (session) => {
      // PG 默认 READ COMMITTED：守卫 SELECT 与 INSERT 之间，装配改版或设备归档事务
      // 可能提交。`FOR UPDATE OF s, n` 同时锁住装配状态与设备节点：改版和归档都要
      // 等本事务提交，事件不会以旧 revision 或已归档设备混入新装配。只锁 `s` 不够：
      // 设备删除先改 `iot_device`，再由触发器把 `iot_node.archived` 置真，它不经过
      // `s` 的行锁。SQLite 的事务写入本身串行，不需要也不支持该子句。
      //
      // 守卫查询一并取回精确租户文本与设备标识：后者不能从 `view.owner` 推，
      // 产品级装配没有单一设备，而事件行只挂在设备节点上。
      const current = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(n.source_id AS TEXT) AS device_id `
        + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`
        + (this.isSqlite ? '' : ' FOR UPDATE OF s, n'),
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)])
      const owner = current.rows[0]
      if (owner === undefined) return null

      const sourceTime = event.sourceTimeMillis === undefined || event.sourceTimeMillis === null
        ? null
        : this.timeValue(event.sourceTimeMillis)
      const inserted = await session.query<Record<string, unknown>>(this.sql(
        `INSERT INTO iot_observed_event(device_node_id,tenant_id,configuration_revision,interaction_key,source,source_channel,source_time,data,delivery_key) `
        + `VALUES (?, (SELECT tenant_id FROM iot_node WHERE id = ?), ?, ?, ?, ?, ?, ${this.jsonParam()}, ?) `
        + `ON CONFLICT(device_node_id, delivery_key) DO NOTHING `
        + `RETURNING CAST(id AS TEXT) AS id, received_at`,
      ), [
        this.id(view.nodeId),
        this.id(view.nodeId),
        view.revision,
        event.key,
        event.source,
        event.sourceChannel ?? null,
        sourceTime,
        stringifyEventData(event.data),
        event.deliveryKey,
      ])
      // 事务已提交但调用方没收到确认时，重试会命中同一投递键。此时读回既有行，
      // 让两次调用复用同一个 eventId 与 received_at，规则账本不会把它当两条事件。
      const insertedRow = inserted.rows[0]
      if (insertedRow !== undefined) {
        return {
          eventId: text(insertedRow.id),
          nodeId: view.nodeId,
          deviceId: text(owner.device_id),
          tenantId: textOrNull(owner.tenant_id),
          key: event.key,
          source: event.source,
          ...(event.sourceChannel === undefined ? {} : { sourceChannel: event.sourceChannel }),
          sourceTimeMillis: event.sourceTimeMillis ?? null,
          receivedAtMillis: epochMillis(insertedRow.received_at) ?? Date.now(),
          data: event.data,
        } satisfies AppendObservedEventResult
      }
      const existing = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(id AS TEXT) AS id, received_at, source_channel FROM iot_observed_event `
        + `WHERE CAST(device_node_id AS TEXT) = ? AND delivery_key = ?`,
      ), [view.nodeId, event.deliveryKey])
      const existingRow = existing.rows[0]
      if (existingRow === undefined) throw new Error('事件冲突后未找到既有行')
      return {
        eventId: text(existingRow.id),
        nodeId: view.nodeId,
        deviceId: text(owner.device_id),
        tenantId: textOrNull(owner.tenant_id),
        key: event.key,
        source: event.source,
        ...(existingRow.source_channel === null || existingRow.source_channel === undefined
          ? {}
          : { sourceChannel: text(existingRow.source_channel) }),
        sourceTimeMillis: event.sourceTimeMillis ?? null,
        receivedAtMillis: epochMillis(existingRow.received_at) ?? Date.now(),
        data: event.data,
      } satisfies AppendObservedEventResult
    })
    // transaction() 成功返回即已提交。事件总线在提交后发出，避免规则看到回滚行；
    // 订阅方抛错由总线吞掉，不能把已提交事件变成调用方的失败。
    if (outcome !== null) this.emitObservedEventOnce(outcome, event.deliveryKey)
    return outcome
  }

  /**
   * 提交后发一次事件总线，并按投递键折叠同一 store 实例内的重复确认。
   *
   * COMMIT 回执丢失时第一次调用不会走到这里，第二次冲突读回必须补发；一旦补发
   * 过，再重试同一投递键只返回既有行，不再重复触发规则。缓存有界，避免高频事件
   * 长期占用内存。
   */
  private emitObservedEventOnce(event: AppendObservedEventResult, deliveryKey: string): void {
    const key = `${event.nodeId}:${deliveryKey}`
    if (this.emittedObservedDeliveries.has(key)) return
    this.emittedObservedDeliveries.add(key)
    while (this.emittedObservedDeliveries.size > OBSERVED_BUS_DELIVERY_LIMIT) {
      const oldest = this.emittedObservedDeliveries.values().next()
      if (oldest.done === true) break
      this.emittedObservedDeliveries.delete(oldest.value)
    }
    emitObservedEventCommitted(event)
  }

  /**
   * 只写历史表（不碰 latest、不更新采集状态），供任务收尾时补写压缩缓冲的尾部点。
   *
   * 为什么不复用 `append()`：那会把 latest 用旧采样覆盖一遍（设备已离线，这些点
   * 的时间戳可能比库里现有的还老，`sampled_at <= EXCLUDED.sampled_at` 守卫挡得住，
   * 但「挡得住」不等于该这么做），还会把采集状态改成 ERROR、把 `next_poll_at`
   * 推到未知时刻 —— 收尾补数据不该产生这些副作用。
   *
   * 仍然保留 revision 守卫：改版后旧版本残留的点不该写进新版本的历史。
   */
  async appendHistory(view: AssemblyView, samples: readonly PropertySample[]): Promise<boolean> {
    if (samples.length === 0) return true
    return await this.db.transaction(async (session) => {
      // 与 `append()` 同一条锁：收尾补写的是旧 revision 的尾部点，更不能在改版或
      // 归档已经提交之后才落进历史表。SQLite 的写事务本身串行，不需要该子句。
      const current = await session.query<Record<string, unknown>>(this.sql(
        `SELECT 1 FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND n.archived = ?`
        + (this.isSqlite ? '' : ' FOR UPDATE OF s, n'),
      ), [view.nodeId, view.revision, this.bool(false)])
      // 注意这里**不**校验 `enabled`：任务是被「停用」取消的，停用前的采样仍然有效，
      // 不该因为它刚好被停用就把最后一段历史丢掉。只挡改版（revision 变化）。
      if (current.rows.length === 0) return false

      const now = this.timeValue(Date.now())
      if (!this.isSqlite) {
        await session.query(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [this.timeValue(Date.now())])
      }
      for (const sample of samples) {
        await session.query(this.sql(
          `INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,`
          + `identifier,value,raw_value,quality,source_time,error,tenant_id) `
          + `VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?,(SELECT tenant_id FROM iot_node WHERE id = ?))`,
        ), [
          now, this.id(sample.propertyId), this.id(view.nodeId), view.revision, sample.key,
          JSON.stringify(sample.value ?? null), JSON.stringify(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
            ? null
            : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
          this.id(view.nodeId),
        ])
      }
      return true
    })
  }

  /** 查 PENDING 并乐观置 RUNNING，同时写入本次执行令牌。 */
  async claimOperations(limit: number): Promise<readonly ClaimedOperation[]> {
    return await this.db.transaction(async (session) => {
      const rows = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(o.id AS TEXT) AS id, CAST(o.device_node_id AS TEXT) AS node_id, `
        + `CAST(n.source_id AS TEXT) AS device_id, CAST(n.tenant_id AS TEXT) AS tenant_id, `
        + `o.kind, o.interaction_key, CAST(o.configuration_revision AS TEXT) AS revision, `
        + `CAST(o.input AS TEXT) AS input, CAST(o.execution_token AS TEXT) AS execution_token `
        + `FROM iot_operation o JOIN iot_node n ON n.id = o.device_node_id `
        + `WHERE o.state = ? ORDER BY o.created_at ASC LIMIT ?`,
      ), ['PENDING', limit])
      const claimed: ClaimedOperation[] = []
      for (const row of rows.rows) {
        const operation = await this.claimRow(session, row)
        if (operation !== null) claimed.push(operation)
      }
      return claimed
    })
  }

  /**
   * 按主键原子领取一条 PENDING 指令，供 Thing 单值请求的「立即执行」端口使用。
   *
   * **先**用一条带 `WHERE state = 'PENDING'` 的 UPDATE 把行改成 RUNNING，
   * 再去读它的完整字段。反过来（先 SELECT 再 UPDATE）在 PG 默认 READ
   * COMMITTED 下会读到旧快照：两个事务都可能先看到 PENDING，一个改成功后
   * 另一个虽然 UPDATE 失败，却可能已经把**旧 revision / 旧 input** 交给了
   * 执行者。这次没有窗口 —— 只有真正完成状态迁移的那一方才读得到这行。
   *
   * 批量 {@link claimOperations} 同样走 `claimRow()`，所以「按 id 领取」与
   * 「按队列领取」不会重复下发同一条。
   */
  async claimOperation(id: string, deviceNodeId?: string): Promise<ClaimedOperation | null> {
    return await this.db.transaction(async (session) => {
      // `deviceNodeId` 给定时把归属带进 UPDATE：端口只可能领到这台设备的记录，
      // 拿别的设备/租户的 id 调用会像「没抢到」一样返回 `null`。
      const token = randomUUID()
      const updated = deviceNodeId === undefined
        ? await session.query(this.sql(
          `UPDATE iot_operation SET state = ?, execution_token = ? `
          + `WHERE CAST(id AS TEXT) = ? AND state = ?`,
        ), ['RUNNING', token, id, 'PENDING'])
        : await session.query(this.sql(
          `UPDATE iot_operation SET state = ?, execution_token = ? `
          + `WHERE CAST(id AS TEXT) = ? AND state = ? AND CAST(device_node_id AS TEXT) = ?`,
        ), ['RUNNING', token, id, 'PENDING', deviceNodeId])
      if (updated.rowCount === 0) return null
      const rows = await session.query<Record<string, unknown>>(this.sql(
        `SELECT CAST(o.id AS TEXT) AS id, CAST(o.device_node_id AS TEXT) AS node_id, `
        + `CAST(n.source_id AS TEXT) AS device_id, CAST(n.tenant_id AS TEXT) AS tenant_id, `
        + `o.kind, o.interaction_key, CAST(o.configuration_revision AS TEXT) AS revision, `
        + `CAST(o.input AS TEXT) AS input, CAST(o.execution_token AS TEXT) AS execution_token `
        + `FROM iot_operation o JOIN iot_node n ON n.id = o.device_node_id `
        + `WHERE CAST(o.id AS TEXT) = ? AND o.state = ? AND o.execution_token = ?`,
      ), [id, 'RUNNING', token])
      const row = rows.rows[0]
      return row === undefined ? null : claimedOf(row)
    })
  }

  /**
   * 批量领取时把一条已读出的 PENDING 行改成 RUNNING。
   *
   * 批量路径仍是「先读一批、再逐条改」：这里丢失的单只是同批另一实例先抢到，
   * 失败方拿到 `null` 直接跳过，不会重复下发；但成功后用的是批内读到的字段。
   * 指令的 `input` / `revision` 在 PENDING 期间不可变（写入与领取同源），
   * 所以这里不构成读旧快照问题。
   */
  private async claimRow(
    session: OrmSession,
    row: Record<string, unknown>,
  ): Promise<ClaimedOperation | null> {
    const token = randomUUID()
    const updated = await session.query(this.sql(
      `UPDATE iot_operation SET state = ?, execution_token = ? `
      + `WHERE CAST(id AS TEXT) = ? AND state = ?`,
    ), ['RUNNING', token, text(row.id), 'PENDING'])
    if (updated.rowCount === 0) return null
    return { ...claimedOf(row), executionToken: token }
  }

  /**
   * 写指令终态，必须携带领取时的执行令牌。
   *
   * 只接受 `RUNNING + 当前令牌`：选主换届已收口为 `INTERRUPTED` 的记录、
   * 或已被另一执行者接手的记录，都不能被迟到的终态覆盖。条件不匹配时抛错，
   * 让执行端知道「这次结果没有落库」，而不是静默成功。
   */
  async completeOperation(
    id: string,
    state: string,
    result: unknown,
    executionToken: string,
  ): Promise<void> {
    // PG 的 now() 必须是 SQL 字面量：当字符串参数传进去会失败在 timestamptz 转换上。
    const completedAt = this.isSqlite ? '?' : 'now()'
    const params: unknown[] = [state, JSON.stringify(result ?? null)]
    if (this.isSqlite) params.push(Date.now())
    params.push(this.id(id), 'RUNNING', executionToken)
    const updated = await this.db.query(this.sql(
      `UPDATE iot_operation SET state = ?, result = ${this.jsonParam()}, completed_at = ${completedAt} `
      + `WHERE CAST(id AS TEXT) = ? AND state = ? AND execution_token = ?`,
    ), params)
    if (updated.rowCount === 0) {
      throw new Error(`操作 ${id} 的执行令牌已失效，终态 ${state} 未写回`)
    }
  }

  get isSqlite(): boolean {
    return this.db.dialect() === 'sqlite'
  }

  private jsonParam(): string {
    return this.isSqlite ? '?' : '?::jsonb'
  }

  private timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  private bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  /**
   * 雪花号始终以十进制字符串绑定：sql.js 里转 Number 会先丢精度，
   * 由 INTEGER 列的 affinity 把文本转成 64 位整数才是无损路径。
   */
  private id(value: string): string {
    return value
  }

  /** platform-db 的 QueryRunner 在 PG 下不替换 `?`，这里显式转成 `$n`。 */
  private sql(statement: string): string {
    if (!this.isSqlite) {
      let index = 0
      return statement.replace(/\?/g, () => `$${++index}`)
    }
    return statement
  }
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function epochMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = String(value)
  if (/^\d+$/.test(raw)) return Number(raw)
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? null : parsed
}

function jsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null
  const trimmed = value.trim()
  if (trimmed === '') return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function clip(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null
  return value.slice(0, 1000)
}

/**
 * 序列化事件 data，同时保留原值里的 JSON 数字原文。
 *
 * 不能先把对象递归复制一遍再 `JSON.stringify`：`parseJsonPreservingNumbers()` 产的
 * `JSON.rawJSON` 标记原型是 `null`，复制会把它变成普通对象；`parseJsonPreservingIntegers()`
 * 把原文记在「父容器 + 槽位」的旁表里，复制后的父容器不在表中，19 位整数就退回舍入值。
 * 因此这里直接对原树序列化，只在 replacer 里处理 BigInt 与旁表命中的整数字面量。
 */
function stringifyEventData(value: unknown): string {
  const rawJson = (JSON as unknown as { rawJSON?: (text: string) => unknown }).rawJSON
  const text = JSON.stringify(value, function replacer(this: unknown, key: string, node: unknown) {
    if (typeof node === 'bigint') return node.toString()
    if (typeof node !== 'number' || Number.isSafeInteger(node) || rawJson === undefined) return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    const original = exactIntegerTextAt(parent, key)
    if (original === undefined || JSON.stringify(node) === original) return node
    return rawJson(original)
  })
  return text ?? 'null'
}

/**
 * 遥测派发快照的 JSON 序列化。
 *
 * 样本值可能来自 MQTT 的保真解析：19 位整数是普通 `number` 加旁表原文。
 * 快照写入数据库前必须把旁表命中写回数字字面量，读取侧再用
 * `parseJsonPreservingNumbers()` 还原。不能直接 `JSON.stringify`，否则恢复出的
 * 规则事实已经舍入，而且无法与首轮实时派发对拍。
 */
function stringifyTelemetryDispatchJson(value: unknown): string {
  return stringifyEventData(value)
}

/** 一条已领到的指令：`input` 按 JSON 原文保真解析，19 位整数不经 `number`。 */
function claimedOf(row: Record<string, unknown>): ClaimedOperation {
  return {
    id: text(row.id),
    nodeId: text(row.node_id),
    deviceId: text(row.device_id),
    tenantId: textOrNull(row.tenant_id),
    kind: text(row.kind),
    key: text(row.interaction_key),
    revision: text(row.revision),
    input: jsonValue(row.input),
    executionToken: text(row.execution_token),
  }
}
