import { namedResultOf } from '@zjarlin/tgm-ext/backend'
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
import { SqlDialect, type Db, type OrmSession } from '@zjarlin/tgm-ext/backend'
import { exactIntegerTextAt } from '@zjarlin/json-kit/shared'
import { currentTimestamp } from '@zjarlin/system-api/backend'
import type { AssemblyView, PropertySample } from '../../shared/assembly.ts'
import type { ComputedPointState } from '../../shared/computed-point.ts'
import {
  boolOf,
  deviceStatusOf,
  effectiveConnectionStateOf,
  STALE_MILLIS,
  worstOf,
} from '../service/connection-state.ts'
import { parseJsonPreservingNumbers, stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import { HistoryCompressionBuffer } from './history-compression-buffer.ts'
import { aggregateLatestInsertSql } from './aggregate-telemetry-sql.ts'
import {
  emitDeviceStatusChangeEvent,
  emitObservedEventCommitted,
  emitTelemetrySampleEvent,
} from './telemetry-event-bus.ts'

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
export interface OperationDb extends Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'> {}

/** 进程内已发总线的投递键上限；只折叠重复确认，不承担持久派发状态。 */
const OBSERVED_BUS_DELIVERY_LIMIT = 4096

/**
 * 单条多值 INSERT 的行数上限。
 *
 * PG 的绑定参数上限是 65535、history 每行 11 个参数；sql.js 实测 12000 个参数
 * 仍正常。取 500 行（5500 参数）既远离两侧上限，也避免单条 SQL 文本过长 ——
 * 再大的批次按这个粒度切块，事务边界仍是一批采样一次。
 */
const MAX_INSERT_ROWS = 500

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
    const params: unknown[] = ['INTERRUPTED', stringifyJsonPreservingNumbers({
      state: 'INTERRUPTED',
      error: '执行进程中断，设备侧是否生效无法确认，未自动重试',
    })]
    if (this.isSqlite) params.push(Date.now())
    params.push('RUNNING')
    const result = namedResultOf(await this.db.client().rawSql(this.sql(
      `UPDATE iot_operation SET state = ?, result = ${this.jsonParam()}, completed_at = ${completedAt} `
      + `WHERE state = ?`,
    ), params))
    return result.rowCount
  }

  /** `TelemetryStore.active()`：只看设备装配，且 enabled + 未归档。 */
  async active(): Promise<readonly ActiveAssembly[]> {
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(n.id AS TEXT) AS node_id, CAST(n.source_id AS TEXT) AS device_id, `
      + `CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(s.revision AS TEXT) AS revision `
      + `FROM iot_node n JOIN iot_assembly_state s ON s.owner_id = n.id `
      + `WHERE n.kind = ? AND n.archived = ? AND s.enabled = ? ORDER BY n.id`,
    ), ['DEVICE', this.bool(false), this.bool(true)]))
    return rows.rows.map((row) => ({
      nodeId: text(row.node_id),
      deviceId: text(row.device_id),
      tenantId: textOrNull(row.tenant_id),
      revision: text(row.revision) || '0',
    }))
  }

  /** `TelemetryStore.checkpoints()`：只认当前 revision，改版后从头开始。 */
  async checkpoints(nodeId: string, revision: string): Promise<ReadonlyMap<string, CollectionCheckpoint>> {
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(connection_id AS TEXT) AS connection_id, next_poll_at, failures `
      + `FROM iot_connection_collection_state `
      + `WHERE CAST(device_node_id AS TEXT) = ? AND CAST(configuration_revision AS TEXT) = ?`,
    ), [nodeId, revision]))
    return new Map(rows.rows.map((row) => [text(row.connection_id), {
      connectionId: text(row.connection_id),
      nextPollAt: epochMillis(row.next_poll_at) ?? Date.now(),
      failures: Number(row.failures ?? 0),
    }]))
  }

  /**
   * 装配停用 / 设备归档后，把设备级连接状态收口为 OFFLINE。
   *
   * `append()` 的守卫要求装配 `enabled=true` 且 revision 匹配，停机路径根本走不到
   * 那次写回 —— 设备在最后一轮采集中写下的 ONLINE 会一直留着，即使采集早停了。
   * 这里按「库里没有启用装配」这个事实反向收口，顺带覆盖 worker 重启前就已经
   * 停机的存量（进程内任务表为空，光靠 tick 比对发现不了）。
   *
   * 写入条件与 `append()` 互斥：那边只在装配启用时写，这边只在没有启用装配时写，
   * 不会互相覆盖。只动非 OFFLINE 的行，稳态下是一条空 UPDATE。
   *
   * 同步写 offline_time：这是设备真正离线的时刻。WHERE 已保证旧状态非 OFFLINE，
   * 所以这里不需要再叠一层 CASE。
   */
  async reconcileOffline(): Promise<number> {
    const clock = currentTimestamp()
    const result = namedResultOf(await this.db.client().rawSql(this.sql(
      `UPDATE iot_device SET device_status = 'OFFLINE', offline_time = ? `
      + `WHERE deleted = 0 AND device_status <> 'OFFLINE' `
      + `AND NOT EXISTS (`
      + `  SELECT 1 FROM iot_node n JOIN iot_assembly_state s ON s.owner_id = n.id `
      + `  WHERE n.source_type = 'iot_device' AND CAST(n.source_id AS TEXT) = CAST(iot_device.id AS TEXT) `
      + `    AND n.archived = ? AND s.enabled = ?`
      + `)`,
    ), [clock, this.bool(false), this.bool(true)]))
    return result.rowCount
  }

  /**
   * 把多行参数按上限切成若干条多值 INSERT，仍在同一事务会话上顺序执行。
   *
   * `buildStatement` 收到本块行数，返回带 `?` 占位符的完整语句。PG 的 `$n`
   * 编号统一交给 {@link sql} 处理，调用方不必自己算参数序号。
   */
  private async insertRows(
    session: OrmSession,
    buildStatement: (rowCount: number) => string,
    rows: readonly (readonly unknown[])[],
  ): Promise<void> {
    if (rows.length === 0) return
    for (let offset = 0; offset < rows.length; offset += MAX_INSERT_ROWS) {
      const chunk = rows.slice(offset, offset + MAX_INSERT_ROWS)
      namedResultOf(await session.sql.rawSql(this.sql(buildStatement(chunk.length)), chunk.flat()))
    }
  }

  /** 历史表只写压缩后的点，一批点合成一条（或按上限切成几条）多值 INSERT。 */
  private async insertHistory(
    session: OrmSession,
    view: AssemblyView,
    samples: readonly PropertySample[],
    now: string | number,
  ): Promise<void> {
    const json = this.jsonParam()
    const rows = samples.map((sample) => [
      now,
      this.id(sample.propertyId),
      this.id(view.nodeId),
      view.revision,
      sample.key,
      stringifyJsonPreservingNumbers(sample.value ?? null),
      stringifyJsonPreservingNumbers(sample.rawValue ?? null),
      sample.quality,
      sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
        ? null
        : this.timeValue(sample.sourceTimeMillis),
      clip(sample.error),
      this.id(view.nodeId),
    ])
    await this.insertRows(session, (rowCount) =>
      `INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,`
      + `identifier,value,raw_value,quality,source_time,error,tenant_id) VALUES `
      + Array.from({ length: rowCount }, () =>
        `(?,?,?,?,?,${json},${json},?,?,?,(SELECT tenant_id FROM iot_node WHERE id = ?))`).join(','),
    rows)
  }

  /** 最新值表按全部采样写，不跟着压缩；同一批内重复点位保留最后一条。 */
  private async insertLatest(
    session: OrmSession,
    view: AssemblyView,
    samples: readonly PropertySample[],
    now: string | number,
  ): Promise<void> {
    // 多值 INSERT 的 ON CONFLICT 不允许同一条语句两次命中同一主键（PG/SQLite 都报
    // "cannot affect row a second time"）。旧逐点循环里后写覆盖前写，这里按
    // propertyId 保留最后一条，语义不变；分块边界上也不会重复。
    const latest = new Map<string, PropertySample>()
    for (const sample of samples) latest.set(sample.propertyId, sample)
    const json = this.jsonParam()
    const rows = [...latest.values()].map((sample) => [
      this.id(sample.propertyId),
      this.id(view.nodeId),
      now,
      sample.key,
      stringifyJsonPreservingNumbers(sample.value ?? null),
      stringifyJsonPreservingNumbers(sample.rawValue ?? null),
      sample.quality,
      sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
        ? null
        : this.timeValue(sample.sourceTimeMillis),
      clip(sample.error),
    ])
    await this.insertRows(session, (rowCount) => aggregateLatestInsertSql(rowCount, json), rows)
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
      readonly oldStatus: string | null
      readonly newStatus: string | null
      readonly dispatchId: string | null
    }> => {
      // PG 默认 READ COMMITTED：守卫 SELECT 与后续写入之间，装配改版或设备归档事务
      // 可能提交。`FOR UPDATE OF s, n` 同时锁住装配状态与设备节点，使二者都要等本
      // 事务提交；只锁 `s` 挡不住归档 —— 设备删除先改 `iot_device`，再由触发器把
      // `iot_node.archived` 置真，不经过装配状态行。SQLite 的写事务本身串行。
      const current = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id `
        + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`
        + this.dialectSql.forUpdateOf('s', 'n'),
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)]))
      if (current.rows.length === 0) {
        return { accepted: false, tenantId: null, oldStatus: null, newStatus: null, dispatchId: null }
      }

      const now = this.timeValue(nowMillis)
      // 历史表只写压缩后的点（本批保留点 + 静默超时补交的尾部点）。
      const history = [...retained, ...expired]
      if (history.length > 0 && !this.isSqlite) {
        namedResultOf(await session.sql.rawSql(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [now]))
      }
      await this.insertHistory(session, view, history, now)

      // 最新值表按**全部采样**写，不看压缩结果：实时画面不能因为历史压缩而滞后，
      // 否则点位的实时值会「跳着变」，误操作风险比多写几行历史大得多。
      await this.insertLatest(session, view, samples, now)

      const healthy = samples.filter((sample) => sample.quality === 'OK').length
      const firstBad = samples.find((sample) => sample.quality !== 'OK')
      const error = connectionError ?? (firstBad === undefined ? undefined : firstBad.error ?? firstBad.quality)
      const qualities = new Set(samples.map(sample => sample.quality))
      const state = healthy > 0 ? (healthy === samples.length && !connectionError ? 'RUNNING' : 'DEGRADED')
        : samples.length === 0 && !connectionError ? 'NO_DATA'
        : qualities.size === 1 && firstBad && ['PLC_INIT_FAILED', 'PLC_NO_DATA', 'PLC_READ_FAILED', 'CONNECT_FAILED',
          'CONNECTION_LOST', 'TIMEOUT', 'NO_DATA', 'INVALID_ADDRESS', 'DEVICE_ERROR', 'PROTOCOL_ERROR'].includes(firstBad.quality)
          ? firstBad.quality : 'ERROR'
      namedResultOf(await session.sql.rawSql(this.sql(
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
      ]))

      // 把设备级连接状态写回 iot_device.device_status，与采集状态同事务提交：
      // 列表下拉、列表列、首页四态统计、规则事实从此读同一列。只有设备级装配
      // （owner.kind === 'DEVICE'）才有单一设备可写；产品级装配没有对应的一行。
      // 带 deleted 守卫：归档已经提交的行不该被在途采集写活。
      //
      // 多连接设备取「最差」那条连接的状态，而不是最后提交的那条：设备挂了三条
      // 连接，两条 ERROR、一条 RUNNING，最后提交的健康连接不能把整台设备刷成在线。
      // 判据与 /assembly/status 完全同源（effectiveConnectionStateOf + worstOf），
      // 否则列表列与状态页会分叉。刚写的这条连接已在上面 upsert，查询能看到它。
      let oldStatus: string | null = null
      let newStatus: string | null = null
      if (view.owner?.kind === 'DEVICE') {
        const connections = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
          `SELECT conn.enabled AS enabled, cs.configuration_revision AS configuration_revision, `
          + `cs.next_poll_at AS next_poll_at, cs.state AS state `
          + `FROM base_node_relation rel `
          + `JOIN iot_connection conn ON conn.id = rel.to_node_id `
          + `LEFT JOIN iot_connection_collection_state cs `
          + `  ON cs.device_node_id = rel.from_node_id AND cs.connection_id = rel.to_node_id `
          + `WHERE rel.from_node_id = ? AND rel.relation = ?`,
        ), [this.id(view.nodeId), 'USES_CONNECTION']))
        const cutoff = nowMillis - STALE_MILLIS
        const states = connections.rows.map((row) => effectiveConnectionStateOf(
          true,
          boolOf(row.enabled),
          view.revision,
          row.state === null && row.configuration_revision === null
            ? undefined
            : {
              configurationRevision: row.configuration_revision,
              nextPollAt: row.next_poll_at,
              state: row.state,
            },
          cutoff,
        ))
        // `iot_device.deleted` 是 integer（不是 boolean），不能走 bool()：PG 会把
        // 绑定的 false 按文本 "false" 解析成 integer，直接 22P02 打断整个采集事务。
        //
        // online_time / offline_time 只在**状态跃迁**时写：从非 ONLINE 进 ONLINE 记
        // 「最后上线」，从非 OFFLINE 进 OFFLINE 记「最后离线」。一直在线时反复刷新
        // online_time 会让「最后上线」退化成「最近采样」，与另一列重复。
        // 时间用 currentTimestamp()（UTC 墙钟），与 create_time / update_time 同口径；
        // 两列都是无时区 timestamp，本地墙钟在 CST 机器上会差 8 小时。
        const status = deviceStatusOf(worstOf(states))
        const clock = currentTimestamp()
        const oldRow = namedResultOf<{ readonly old_status: unknown }>(await session.sql.rawSql(this.sql(
          `SELECT d.device_status AS old_status FROM iot_device d `
          + `WHERE CAST(d.id AS TEXT) = ? AND d.deleted = 0`,
        ), [this.id(view.owner.id)]))
        oldStatus = textOrNull(oldRow.rows[0]?.old_status) || 'UNKNOWN'
        namedResultOf(await session.sql.rawSql(this.sql(
          `UPDATE iot_device SET device_status = ?, `
          + `online_time = CASE WHEN ? = 'ONLINE' AND COALESCE(device_status, '') <> 'ONLINE' `
          + `THEN ? ELSE online_time END, `
          + `offline_time = CASE WHEN ? = 'OFFLINE' AND COALESCE(device_status, '') <> 'OFFLINE' `
          + `THEN ? ELSE offline_time END `
          + `WHERE CAST(id AS TEXT) = ? AND deleted = 0`,
        ), [status, status, clock, status, clock, this.id(view.owner.id)]))
        newStatus = status
      }
      const identifiers = [...new Set(samples.map((sample) => sample.key))]
      const tenantId = textOrNull(current.rows[0]?.tenant_id)
      if (identifiers.length === 0) {
        return { accepted: true, tenantId, oldStatus, newStatus, dispatchId: null }
      }
      // 派发头与 latest / history 同一事务：进程在提交后、发总线前退出时，补扫
      // 仍能从这里恢复。样本快照必须落在派发头里，不能恢复时再读 latest，否则
      // 会把后续批次的新值冒充成本批事件。
      const inserted = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `INSERT INTO iot_rule_telemetry_dispatch(device_node_id,device_id,tenant_id,identifiers,samples,at_millis) `
        + `VALUES (?,?,?,${this.jsonParam()},${this.jsonParam()},?) RETURNING CAST(id AS TEXT) AS id`,
      ), [
        this.id(view.nodeId),
        view.owner?.kind === 'DEVICE' ? this.id(view.owner.id) : null,
        tenantId,
        stringifyJsonPreservingNumbers(identifiers),
        stringifyJsonPreservingNumbers(samples.map((sample) => ({
          identifier: sample.key,
          value: sample.value ?? null,
          quality: sample.quality,
          sourceTimeMillis: sample.sourceTimeMillis ?? null,
          error: sample.error ?? null,
        }))),
        nowMillis,
      ]))
      return {
        accepted: true,
        tenantId,
        oldStatus,
        newStatus,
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
      // 状态跃迁（上线/离线/心跳丢失切换）才发；稳态重复刷新不触发规则。
      if (outcome.oldStatus !== null && outcome.newStatus !== null
        && outcome.oldStatus !== outcome.newStatus) {
        emitDeviceStatusChangeEvent({
          nodeId: view.nodeId,
          deviceId: view.owner?.kind === 'DEVICE' ? view.owner.id : '',
          tenantId: outcome.tenantId,
          oldStatus: outcome.oldStatus,
          newStatus: outcome.newStatus,
          atMillis: nowMillis,
        })
      }
    }
    return outcome.accepted
  }

  /**
   * 写入一批**计算点**样本与它们的状态。
   *
   * 为什么与 `append()` 分开而不是加一个参数：
   *
   * - 计算点的节奏由自己的循环决定（默认 5 秒一轮），与每条连接的轮询周期无关；
   * - 计算样本**不参与**连接健康判定：它没有连接，把它的质量混进
   *   `iot_connection_collection_state` 会让一条断了线的连接看起来是 DEGRADED
   *   而不是 ERROR，现场排查方向会被带偏；
   * - 计算点的状态（积分累计、窗口基线）必须和样本**同一个事务**，否则进程在两次
   *   写之间崩溃会让累计值比历史曲线少一段或多一段。
   *
   * 守卫与 `append()` 同口径（revision + enabled + 未归档）：装配改版后旧任务的
   * 计算结果不能再写进新版本。返回 false 表示调用方应当结束这条任务。
   *
   * 历史仍走压缩缓冲，精度取定义上的 `historyPrecision`：累计类点位每秒一个点，
   * 不压缩的话一天就是几万行。
   */
  async appendDerived(
    view: AssemblyView,
    samples: readonly PropertySample[],
    states: readonly ComputedPointState[],
    precisions: ReadonlyMap<string, number | null>,
    nowMillis: number = Date.now(),
  ): Promise<boolean> {
    if (samples.length === 0 && states.length === 0) return true
    // 与 `append()` 同一条取舍：压缩是有状态的，必须在事务之前推进，
    // 否则回滚不会退回缓冲，数据没写进去但点已经被「吃掉」了。
    const retained = samples.flatMap((sample) =>
      this.historyBuffer.accept(`${view.nodeId}:${sample.key}`, sample, precisions.get(sample.key) ?? null))

    const outcome = await this.db.transaction(async (session): Promise<boolean> => {
      const current = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id `
        + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`
        + (this.isSqlite ? '' : ' FOR UPDATE OF s, n'),
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)]))
      if (current.rows.length === 0) return false

      const now = this.timeValue(nowMillis)
      if (retained.length > 0 && !this.isSqlite) {
        namedResultOf(await session.sql.rawSql(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [now]))
      }
      await this.insertHistory(session, view, retained, now)
      await this.insertLatest(session, view, samples, now)
      await this.upsertComputedStates(session, states, now)
      return true
    })
    return outcome
  }

  /** 计算点运行状态的回写：一张行数等于「启用中的计算点」的小表，逐条 upsert。 */
  private async upsertComputedStates(
    session: OrmSession,
    states: readonly ComputedPointState[],
    now: string | number,
  ): Promise<void> {
    for (const state of states) {
      namedResultOf(await session.sql.rawSql(this.sql(
        `INSERT INTO iot_computed_state(point_id, accumulator, last_source_millis, window_start_millis, `
        + `window_baseline, window_emitted_millis, updated_at) VALUES (?,?,?,?,?,?,?) `
        + `ON CONFLICT(point_id) DO UPDATE SET accumulator = EXCLUDED.accumulator, `
        + `last_source_millis = EXCLUDED.last_source_millis, `
        + `window_start_millis = EXCLUDED.window_start_millis, `
        + `window_baseline = EXCLUDED.window_baseline, `
        + `window_emitted_millis = EXCLUDED.window_emitted_millis, updated_at = EXCLUDED.updated_at`,
      ), [
        this.id(state.pointId),
        state.accumulator,
        state.lastSourceMillis,
        state.windowStartMillis,
        state.windowBaseline === null ? null : JSON.stringify(state.windowBaseline),
        state.windowEmittedMillis,
        now,
      ]))
    }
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
   * JSON 文本，19 位整数原文与 `bigint` 由
   * {@link stringifyJsonPreservingNumbers} 负责落库保真。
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
      const current = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id, CAST(n.source_id AS TEXT) AS device_id `
        + `FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND s.enabled = ? AND n.archived = ?`
        + this.dialectSql.forUpdateOf('s', 'n'),
      ), [view.nodeId, view.revision, this.bool(true), this.bool(false)]))
      const owner = current.rows[0]
      if (owner === undefined) return null

      const sourceTime = event.sourceTimeMillis === undefined || event.sourceTimeMillis === null
        ? null
        : this.timeValue(event.sourceTimeMillis)
      const inserted = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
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
        stringifyJsonPreservingNumbers(event.data),
        event.deliveryKey,
      ]))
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
      const existing = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(id AS TEXT) AS id, received_at, source_channel FROM iot_observed_event `
        + `WHERE CAST(device_node_id AS TEXT) = ? AND delivery_key = ?`,
      ), [view.nodeId, event.deliveryKey]))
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
      const current = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT 1 FROM iot_assembly_state s JOIN iot_node n ON n.id = s.owner_id `
        + `WHERE CAST(s.owner_id AS TEXT) = ? AND CAST(s.revision AS TEXT) = ? `
        + `AND n.archived = ?`
        + this.dialectSql.forUpdateOf('s', 'n'),
      ), [view.nodeId, view.revision, this.bool(false)]))
      // 注意这里**不**校验 `enabled`：任务是被「停用」取消的，停用前的采样仍然有效，
      // 不该因为它刚好被停用就把最后一段历史丢掉。只挡改版（revision 变化）。
      if (current.rows.length === 0) return false

      const now = this.timeValue(Date.now())
      if (!this.isSqlite) {
        namedResultOf(await session.sql.rawSql(this.sql('SELECT iot_ensure_aggregate_partition(?)'), [this.timeValue(Date.now())]))
      }
      for (const sample of samples) {
        namedResultOf(await session.sql.rawSql(this.sql(
          `INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,`
          + `identifier,value,raw_value,quality,source_time,error,tenant_id) `
          + `VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?,?,(SELECT tenant_id FROM iot_node WHERE id = ?))`,
        ), [
          now, this.id(sample.propertyId), this.id(view.nodeId), view.revision, sample.key,
          stringifyJsonPreservingNumbers(sample.value ?? null), stringifyJsonPreservingNumbers(sample.rawValue ?? null),
          sample.quality,
          sample.sourceTimeMillis === undefined || sample.sourceTimeMillis === null
            ? null
            : this.timeValue(sample.sourceTimeMillis),
          clip(sample.error),
          this.id(view.nodeId),
        ]))
      }
      return true
    })
  }

  /** 查 PENDING 并乐观置 RUNNING，同时写入本次执行令牌。 */
  async claimOperations(limit: number): Promise<readonly ClaimedOperation[]> {
    return await this.db.transaction(async (session) => {
      const rows = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(o.id AS TEXT) AS id, CAST(o.device_node_id AS TEXT) AS node_id, `
        + `CAST(n.source_id AS TEXT) AS device_id, CAST(n.tenant_id AS TEXT) AS tenant_id, `
        + `o.kind, o.interaction_key, CAST(o.configuration_revision AS TEXT) AS revision, `
        + `CAST(o.input AS TEXT) AS input, CAST(o.execution_token AS TEXT) AS execution_token `
        + `FROM iot_operation o JOIN iot_node n ON n.id = o.device_node_id `
        + `WHERE o.state = ? ORDER BY o.created_at ASC LIMIT ?`,
      ), ['PENDING', limit]))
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
        ? namedResultOf(await session.sql.rawSql(this.sql(
          `UPDATE iot_operation SET state = ?, execution_token = ? `
          + `WHERE CAST(id AS TEXT) = ? AND state = ?`,
        ), ['RUNNING', token, id, 'PENDING']))
        : namedResultOf(await session.sql.rawSql(this.sql(
          `UPDATE iot_operation SET state = ?, execution_token = ? `
          + `WHERE CAST(id AS TEXT) = ? AND state = ? AND CAST(device_node_id AS TEXT) = ?`,
        ), ['RUNNING', token, id, 'PENDING', deviceNodeId]))
      if (updated.rowCount === 0) return null
      const rows = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
        `SELECT CAST(o.id AS TEXT) AS id, CAST(o.device_node_id AS TEXT) AS node_id, `
        + `CAST(n.source_id AS TEXT) AS device_id, CAST(n.tenant_id AS TEXT) AS tenant_id, `
        + `o.kind, o.interaction_key, CAST(o.configuration_revision AS TEXT) AS revision, `
        + `CAST(o.input AS TEXT) AS input, CAST(o.execution_token AS TEXT) AS execution_token `
        + `FROM iot_operation o JOIN iot_node n ON n.id = o.device_node_id `
        + `WHERE CAST(o.id AS TEXT) = ? AND o.state = ? AND o.execution_token = ?`,
      ), [id, 'RUNNING', token]))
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
    const updated = namedResultOf(await session.sql.rawSql(this.sql(
      `UPDATE iot_operation SET state = ?, execution_token = ? `
      + `WHERE CAST(id AS TEXT) = ? AND state = ?`,
    ), ['RUNNING', token, text(row.id), 'PENDING']))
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
    const params: unknown[] = [state, stringifyJsonPreservingNumbers(result ?? null)]
    if (this.isSqlite) params.push(Date.now())
    params.push(this.id(id), 'RUNNING', executionToken)
    const updated = namedResultOf(await this.db.client().rawSql(this.sql(
      `UPDATE iot_operation SET state = ?, result = ${this.jsonParam()}, completed_at = ${completedAt} `
      + `WHERE CAST(id AS TEXT) = ? AND state = ? AND execution_token = ?`,
    ), params))
    if (updated.rowCount === 0) {
      throw new Error(`操作 ${id} 的执行令牌已失效，终态 ${state} 未写回`)
    }
  }

  get isSqlite(): boolean {
    return this.db.dialect() === 'sqlite'
  }

  private get dialectSql(): SqlDialect {
    return new SqlDialect(() => this.db.dialect())
  }

  private jsonParam(): string {
    return new SqlDialect(() => this.db.dialect()).jsonParam('?')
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

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  private sql(statement: string): string {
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
    return parseJsonPreservingNumbers(trimmed)
  } catch {
    return trimmed
  }
}

function clip(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null
  return value.slice(0, 1000)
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
