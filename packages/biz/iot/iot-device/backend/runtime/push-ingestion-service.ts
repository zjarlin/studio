/**
 * 推送接入按设备时间写旧遥测历史与最新值。WoT 绑定另按接收时间写聚合历史与最新值，
 * 属性、设备节点、租户和装配版本均来自绑定图，与 JVM 的 InboundThingModelIngestionService 一致。
 *
 * 载荷按 `payloadEncoding` 转成 UTF-8 文本。四信、讯饶网关按连接配置解码，
 * 通用 JSON 按物模型绑定配置解码。报文内的来源键只用于映射过滤；
 * 写入的设备、节点和租户始终取当前路由。
 *
 * ## 错误语义与旧 JVM 对齐
 *
 * 旧实现的「找不到设备 / 绑定不存在 / 没有可用映射 / 编解码能力不存在 / 报文
 * 格式不合法」都抛 `IllegalArgumentException`，被 Ktor `StatusPages` 映射成
 * HTTP 200 + 业务码 400。这里用 `platformError('validation', ...)` 表达同一类
 * 错误 —— `legacy-app` 的信封分支同样给 200 + `code:400`。真正的服务端故障
 * （数据库写失败、绑定配置是坏 JSON、报文不是合法 JSON）保持普通 `Error`，
 * 仍落到 500，不能为了「让网关好过」把缺陷伪装成 400。
 */
import { createHash } from 'node:crypto'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { jsonTokenText } from '@zjarlin/json-kit/shared'
import { GRM_DB, namedResultOf, SqlDialect, type Db, type OrmSession } from '@zjarlin/tgm-ext/backend'
import {
  decodeGatewayTelemetry,
  decodeJsonTelemetry,
  decodePayloadText,
  TelemetryInputError,
  toJsonTelemetryConfig,
  type JsonTelemetryEvent,
} from '@zjarlin/iot-driver-ui/backend'
import { aggregateLatestInsertSql } from './aggregate-telemetry-sql.ts'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import {
  emitTelemetrySampleEvent,
  type TelemetrySampleValue,
} from './telemetry-event-bus.ts'

/** 一次入站请求；HTTP 回调和 MQTT 帧都收敛到这个形状。 */
export interface PushIngestionRequest {
  readonly sourceNodeKey: string
  readonly channel: string
  readonly payload: string
  readonly payloadEncoding: string
  readonly attributes: Readonly<Record<string, string>>
}

/** 单条属性事件的处置结果。 */
export interface PushIngestionEventResult {
  readonly eventType: string
  readonly thingIdentifier: string | null
  readonly accepted: boolean
  readonly reason?: string
}

/** 一次入站的汇总结果；与旧 JVM `InboundIngestionResult` 逐字同形。 */
export interface PushIngestionResult {
  readonly accepted: number
  readonly ignored: number
  readonly events: readonly PushIngestionEventResult[]
}

/** 一条「设备 → 绑定」路由；`connectionBindingId` 是写库时的 binding_id。 */
interface IngestionRoute {
  readonly thingBindingId: string
  readonly deviceId: string
  /** 对应未归档 DEVICE 图节点的十进制文本；规则引擎按它定位设备。 */
  readonly nodeId: string
  /** 设备节点租户的十进制文本；19 位编号在写库前不能经过 JS number。 */
  readonly tenantId: string | null
  readonly connectionBindingId: string
  readonly thingModelId: string
  readonly capabilityKey: string | null
  readonly bindingConfiguration: Record<string, unknown>
  readonly connectionConfiguration: Record<string, unknown>
  readonly sourceNodeKey: string | null
  readonly thingIdentifier: string | null
}

interface AggregateTarget {
  readonly propertyId: string
  readonly ownerId: string
  readonly revision: string
}

/**
 * 入站服务。
 *
 * 连接面只取 `dialect` / `query` / `transaction`：写入需要事务，且 `?::jsonb` 与
 * 毫秒整数按方言分支 —— 与 `RuntimeTelemetryStore` 同一收窄理由。
 */
@Single()
export class PushIngestionService {
  private readonly db: Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'>
  /** 本进程已派发的样本键；只用于提交回执丢失后的补发去重。 */
  private readonly dispatchedSamples = new Set<string>()

  /**
   * 容器形态由 `@inject(GRM_DB)` 给连接；运行时/用例要自己传一个收窄后的连接
   * （`PushIngestionRuntime` 拿的是同一个 `Db`，测试用内存库适配器）。
   */
  constructor(@inject(GRM_DB) connection: Pick<Db, 'dialect' | 'query' | 'transaction' | 'client'>) {
    this.db = connection
  }

  /**
   * HTTP 网关回调：按 `sourceNodeKey` 找到设备，再取它全部启用的绑定。
   *
   * 设备键匹配与旧实现一致：`device_key = ? OR CAST(id AS TEXT) = ?`，只认
   * `deleted = 0`，多行取 id 最小的一行。找不到时明确报错（不静默返回 0 条）。
   */
  async ingest(request: PushIngestionRequest): Promise<PushIngestionResult> {
    const device = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(id AS TEXT) AS id FROM iot_device `
      + `WHERE (device_key = ? OR CAST(id AS TEXT) = ?) AND deleted = ? ORDER BY id LIMIT 1`,
    ), [request.sourceNodeKey, request.sourceNodeKey, 0]))
    const deviceId = device.rows[0]?.id
    if (deviceId === undefined) {
      throw platformError('validation', `未找到上报设备: ${request.sourceNodeKey}`)
    }
    // 租户取设备图节点（`iot_node`），与旧 JVM `tenantOf()` 一致：绑定表的
    // `tenant_id` 是配置归属，设备实际归属可能在建绑定后改过。
    const routes = await this.routesByOwner(String(deviceId), await this.tenantOfNode(String(deviceId)))
    return await this.ingestRoutes(
      routes,
      request.channel,
      request.payload,
      request.payloadEncoding,
      request.attributes,
      Date.now(),
      undefined,
    )
  }

  /**
   * 连接绑定驱动的入站：MQTT 消费任务用这一条。
   *
   * 绑定停用/删除后这里抛错，消费任务按帧级失败记录日志并继续订阅（与旧 JVM
   * 「单帧处理失败只记日志」一致）；真正的收敛由推送运行时在下一次 tick
   * 取消任务完成。
   */
  async ingestConnection(
    connectionBindingId: string,
    channel: string,
    payload: string,
    payloadEncoding: string = 'TEXT',
    attributes: Readonly<Record<string, string>> = {},
    /** 帧重放必须复用同一接收时刻；缺省是当前时刻。 */
    receivedAtMillis: number = Date.now(),
    /** 订阅任务启动时看到的配置原文；MQTT 运行时用它拦住旧订阅的迟到帧。 */
    expectedFingerprint?: string,
  ): Promise<PushIngestionResult> {
    const binding = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(owner_node_id AS TEXT) AS owner_node_id, CAST(tenant_id AS TEXT) AS tenant_id `
      + `FROM iot_driver_binding WHERE CAST(id AS TEXT) = ? AND deleted = ? AND status = ?`,
    ), [connectionBindingId, 0, 1]))
    const row = binding.rows[0]
    if (row === undefined) {
      throw platformError('validation', `连接绑定不存在或已停用: ${connectionBindingId}`)
    }
    const routes = await this.routesByOwner(
      String(row.owner_node_id),
      textOrNull(row.tenant_id),
      connectionBindingId,
    )
    return await this.ingestRoutes(
      routes,
      channel,
      payload,
      payloadEncoding,
      attributes,
      receivedAtMillis,
      expectedFingerprint,
    )
  }

  private async ingestRoutes(
    routes: readonly IngestionRoute[],
    channel: string,
    payload: string,
    payloadEncoding: string,
    attributes: Readonly<Record<string, string>>,
    receivedAtMillis: number,
    expectedFingerprint: string | undefined,
  ): Promise<PushIngestionResult> {
    const results: PushIngestionEventResult[] = []
    let decodedCount = 0
    // 与旧 JVM 一致：先把载荷按编码解成文本，再交给解码器。
    // 编码/报文形状错误是 `TelemetryInputError`，统一翻成 400。
    const text = inputOrThrow(() => decodePayloadText(payload, payloadEncoding))
    // 重放复用原接收时刻；帧摘要区分同一毫秒到达的不同报文，库里不保存原始载荷。
    let digest: string | undefined
    const frameDigest = () => digest ??= createHash('sha256').update(JSON.stringify([channel, text])).digest('hex')
    for (const route of routes) {
      // 同一帧的重试必须使用同一个接收时刻；报文缺设备时间时，解码器会拿它
      // 作为 sampled_at，重试若重新取时钟会绕过历史主键，留下重复行。
      const decoded = inputOrThrow(() => decodeRoute(route, text, receivedAtMillis))
      decodedCount += decoded.length
      const events = decoded.filter((event) =>
        (route.sourceNodeKey === null || event.sourceNodeKey === route.sourceNodeKey)
        && (route.capabilityKey === null || route.thingIdentifier === null || event.thingIdentifier === route.thingIdentifier))
      const outcomes = await this.persist(route, events, receivedAtMillis, frameDigest, expectedFingerprint)
      for (const outcome of outcomes) {
        results.push(outcome)
      }
    }
    const accepted = results.filter((item) => item.accepted).length
    return { accepted, ignored: decodedCount - accepted, events: results }
  }

  /**
   * 取某个 owner 的全部启用绑定。
   *
   * 与旧 `routesByOwner` 对齐：`iot_thing_binding` 与 `iot_driver_binding` 双表都
   * 要 `deleted=0 AND status=1`，绑定的能力键优先于连接的（绑定可以覆盖编解码）。
   * 一台设备在这个面板里没有任何可用映射时，旧实现抛错；这里保持一致。
   */
  private async routesByOwner(
    ownerNodeId: string,
    tenantId: string | null,
    connectionBindingId?: string,
  ): Promise<readonly IngestionRoute[]> {
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(tb.id AS TEXT) AS thing_binding_id, CAST(tb.thing_model_id AS TEXT) AS thing_model_id, `
      + `CAST(n.id AS TEXT) AS device_node_id, `
      + `tb.capability_key AS binding_capability_key, tb.configuration AS binding_configuration, `
      + `CAST(db.id AS TEXT) AS connection_binding_id, db.capability_key AS connection_capability_key, `
      + `db.configuration AS connection_configuration `
      + `FROM iot_thing_binding tb JOIN iot_driver_binding db ON db.id = tb.connection_binding_id `
      + `LEFT JOIN iot_node n ON n.id = (SELECT MIN(device_node.id) FROM iot_node device_node `
      + `WHERE device_node.source_type = ? `
      + `AND CAST(device_node.source_id AS TEXT) = CAST(tb.owner_node_id AS TEXT) `
      + `AND device_node.archived = ?) `
      + `WHERE CAST(tb.owner_node_id AS TEXT) = ? AND tb.deleted = ? AND tb.status = ? `
      + `AND db.deleted = ? AND db.status = ? `
      + (connectionBindingId === undefined ? '' : 'AND CAST(db.id AS TEXT) = ? ')
      + `ORDER BY tb.id`,
    ), connectionBindingId === undefined
      ? ['iot_device', this.bool(false), ownerNodeId, 0, 1, 0, 1]
      : ['iot_device', this.bool(false), ownerNodeId, 0, 1, 0, 1, connectionBindingId]))
    if (rows.rows.length === 0) {
      throw platformError('validation', '设备尚未配置可用的物模型接入映射')
    }
    return rows.rows.map((row) => {
      const binding = jsonObject(row.binding_configuration)
      return {
        thingBindingId: text(row.thing_binding_id),
        deviceId: ownerNodeId,
        nodeId: text(row.device_node_id),
        tenantId,
        connectionBindingId: text(row.connection_binding_id),
        thingModelId: text(row.thing_model_id),
        capabilityKey: text(row.binding_capability_key) || text(row.connection_capability_key) || null,
        bindingConfiguration: binding,
        connectionConfiguration: jsonObject(row.connection_configuration),
        sourceNodeKey: stringOrNull(binding.sourceNodeKey),
        thingIdentifier: stringOrNull(binding.thingIdentifier),
      }
    })
  }

  /**
   * `iot_node` 里设备节点的租户；没有节点时回退 null（旧实现同）。
   *
   * 租户以 `CAST(... AS TEXT)` 取回并原样交给写库参数：19 位编号一旦经过
   * JS number 会先舍入，旧实现的安全整数判断还会把它降级成 NULL，导致
   * HTTP 入站的遥测行失去租户归属。
   */
  private async tenantOfNode(deviceId: string): Promise<string | null> {
    const rows = namedResultOf<Record<string, unknown>>(await this.db.client().rawSql(this.sql(
      `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id FROM iot_node n `
      + `WHERE n.source_type = ? AND CAST(n.source_id AS TEXT) = ? AND n.archived = ? ORDER BY n.id LIMIT 1`,
    ), ['iot_device', deviceId, this.bool(false)]))
    const value = textOrNull(rows.rows[0]?.tenant_id)
    return value === null || value === '' ? null : value
  }

  /** 旧物模型只有标识。WoT 绑定另外取本体及组件属性的图节点坐标与装配版本。 */
  private async propertyTargets(route: IngestionRoute, session: OrmSession): Promise<ReadonlyMap<string, AggregateTarget | null>> {
    if (BigInt(route.thingModelId) > 0n) {
      const rows = namedResultOf<{ identifier: string }>(await session.sql.rawSql(
        'SELECT identifier FROM iot_thing_model WHERE CAST(id AS TEXT) = ? AND deleted = ? AND type = ?',
        [route.thingModelId, 0, '1'],
      ))
      return new Map(rows.rows.map(({ identifier }) => [identifier, null]))
    }
    // 网关只能写当前绑定的设备图。通用映射仍可绑定产品，按业务编号优先选设备。
    const gateway = route.capabilityKey !== null
    if (gateway && route.nodeId === '') {
      return new Map()
    }
    const rootFilter = gateway
      ? "id = ? AND source_type = 'iot_device'"
      : "source_type IN ('iot_device', 'iot_product')"
    const rows = namedResultOf<{ identifier: string; property_id: string; owner_id: string; revision: string | null }>(
      await session.sql.rawSql(
        `WITH root AS (
           SELECT id FROM iot_node WHERE ${rootFilter}
             AND CAST(source_id AS TEXT) = ? AND archived = ?
           ORDER BY CASE source_type WHEN 'iot_device' THEN 0 ELSE 1 END, id LIMIT 1
         ), owners AS (
           SELECT id, '' AS prefix FROM root
           UNION ALL
           SELECT c.id, c.component_key || '.' || c.instance_key || '.'
           FROM root JOIN base_node_relation r ON r.from_node_id = root.id AND r.relation = 'COMPONENT'
           JOIN iot_component_instance c ON c.id = r.to_node_id
         )
         SELECT o.prefix || i.identifier AS identifier, CAST(i.id AS TEXT) AS property_id,
           CAST(root.id AS TEXT) AS owner_id, CAST(s.revision AS TEXT) AS revision
         FROM owners o CROSS JOIN root LEFT JOIN iot_assembly_state s ON s.owner_id = root.id
         JOIN base_node_relation r ON r.from_node_id = o.id AND r.relation = 'PROPERTY'
         JOIN iot_interaction_instance i ON i.id = r.to_node_id
         JOIN iot_node n ON n.id = i.id AND n.archived = ?`,
        [...(gateway ? [route.nodeId] : []), route.deviceId, this.bool(false), this.bool(false)],
      ))
    return new Map(rows.rows.map((row) => [row.identifier, {
      propertyId: row.property_id, ownerId: row.owner_id, revision: row.revision ?? '0',
    }]))
  }

  /**
   * 写历史与最新值。一个路由一次事务：旧实现也是「每条路由一个连接 + 一个事务」。
   *
   * `received_at` 用数据库缺省（PG `clock_timestamp()`，SQLite 列缺省），
   * 历史表的 `sampled_at` 用设备时间（缺失时取接收时刻，由解码器保证）。
   */
  private async persist(
    route: IngestionRoute,
    events: readonly JsonTelemetryEvent[],
    receivedAtMillis: number,
    frameDigest: () => string,
    expectedFingerprint: string | undefined,
  ): Promise<readonly PushIngestionEventResult[]> {
    if (events.length === 0) return []
    const results: PushIngestionEventResult[] = []
    let persisted: {
      readonly samples: readonly TelemetrySampleValue[]
      readonly dispatchId: string | null
    }
    try {
      persisted = await this.db.transaction(async (session: OrmSession) => {
        if (expectedFingerprint !== undefined) {
          // 配置更新的数据库事务可能正持着绑定行锁；FOR UPDATE 让本帧先等它提交，
          // 再按提交后的配置原文判定。旧订阅在下一轮 tick 重建前的迟到帧因此不会
          // 用新映射解释旧报文。
          const configurationExpr = this.isSqlite ? 'configuration' : 'configuration::text'
          const current = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
            `SELECT ${configurationExpr} AS configuration FROM iot_driver_binding `
            + `WHERE CAST(id AS TEXT) = ? AND deleted = ? AND status = ?`
            + (this.isSqlite ? '' : ' FOR UPDATE'),
          ), [route.connectionBindingId, 0, 1]))
          const fingerprint = textOrNull(current.rows[0]?.configuration)
          if (fingerprint !== expectedFingerprint) {
            throw platformError('validation', '连接绑定配置已变化，已丢弃旧订阅帧')
          }
        }
        // 本轮样本必须在事务内确定：提交成功后用同一结果发总线。同一时间戳或更旧
        // 样本的重放不会推进 latest，因此正常重试不会再次派发规则。
        const samples = new Map<string, TelemetrySampleValue>()
        const targets = await this.propertyTargets(route, session)
        const receivedAt = this.timeValue(receivedAtMillis)
        for (const [index, event] of events.entries()) {
          const { eventType, thingIdentifier } = event
          const target = targets.get(thingIdentifier)
          if (thingIdentifier.trim() === '' || target === undefined) {
            const reason = thingIdentifier.trim() === '' ? '解码结果缺少属性标识' : '属性不属于绑定物模型'
            results.push({ eventType, thingIdentifier, accepted: false, reason })
            continue
          }
          results.push({ eventType, thingIdentifier, accepted: true })
          const sampledAt = this.timeValue(event.occurredAtEpochMillis)
          // PG 的分区函数是 per-row 的：先确保当月分区存在，再插入。
          if (!this.isSqlite) {
            namedResultOf(await session.sql.rawSql(this.sql('SELECT iot_ensure_telemetry_partition(?)'), [sampledAt]))
          }
          const value = stringifyJsonPreservingNumbers(event.value ?? null)
          namedResultOf(await session.sql.rawSql(this.sql(
            `INSERT INTO iot_telemetry(sampled_at,binding_id,tenant_id,device_id,identifier,value,raw_value,`
            + `quality,error) VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?) `
            + `ON CONFLICT(sampled_at,binding_id,identifier) DO UPDATE SET `
            + `tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id, value = EXCLUDED.value, `
            + `raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error`,
          ), [
            sampledAt, route.connectionBindingId, route.tenantId, route.deviceId,
            event.thingIdentifier, value, value, 'OK', null,
          ]))
          if (target !== null) {
            const provenance = JSON.stringify({ thingBindingId: route.thingBindingId, frameDigest: frameDigest(), index })
            const sourceTime = this.timeValue(Math.max(0, event.occurredAtEpochMillis))
            const aggregateValue = event.value === undefined ? null : value
            await this.appendAggregate(session, target, thingIdentifier, aggregateValue, sourceTime, receivedAt, provenance)
          }
          // 只有真正推进了 latest 的行才属于“本批新样本”。同一时间戳或更旧样本的
          // 重放必须返回空行，否则提交后回执失败的重试会把已处理样本再次送给规则引擎。
          const latest = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
            `INSERT INTO iot_telemetry_latest(binding_id,tenant_id,device_id,identifier,sampled_at,value,`
            + `raw_value,quality,error) VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?) `
            + `ON CONFLICT(binding_id,identifier) DO UPDATE SET `
            + `sampled_at = EXCLUDED.sampled_at, tenant_id = EXCLUDED.tenant_id, `
            + `device_id = EXCLUDED.device_id, value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, `
            + `quality = EXCLUDED.quality, error = EXCLUDED.error `
            + `WHERE iot_telemetry_latest.sampled_at < EXCLUDED.sampled_at `
            + `RETURNING identifier`,
          ), [
            route.connectionBindingId, route.tenantId, route.deviceId, event.thingIdentifier,
            sampledAt, value, value, 'OK', null,
          ]))
          if (latest.rows.length === 0) continue
          samples.set(event.thingIdentifier, {
            identifier: event.thingIdentifier,
            value: event.value ?? null,
            quality: 'OK',
            sourceTimeMillis: event.occurredAtEpochMillis,
            error: null,
          })
        }
        const committedSamples = [...samples.values()]
        let insertedDispatchId: string | null = null
        if (committedSamples.length > 0 && route.nodeId !== '') {
          const inserted = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(this.sql(
            `INSERT INTO iot_rule_telemetry_dispatch(device_node_id,device_id,tenant_id,identifiers,samples,at_millis) `
            + `VALUES (?,?,?,${this.jsonParam()},${this.jsonParam()},?) RETURNING CAST(id AS TEXT) AS id`,
          ), [
            route.nodeId,
            route.deviceId,
            route.tenantId,
            stringifyJsonPreservingNumbers(committedSamples.map((sample) => sample.identifier)),
            stringifyJsonPreservingNumbers(committedSamples),
            Date.now(),
          ]))
          insertedDispatchId = textOrNull(inserted.rows[0]?.id)
        }
        return { samples: committedSamples, dispatchId: insertedDispatchId }
      })
    } catch (error) {
      // 回执丢失时无法区分 COMMIT 成功但结果未返回，还是事务已经回滚。此时
      // 不能发布实时事件：成功批次由持久派发头交给补扫恢复，回滚批次没有头，
      // 两条路径都不会重复或凭空触发规则。
      throw error
    }
    this.publishCommittedSamples(route, persisted.samples, persisted.dispatchId)
    return results
  }

  private async appendAggregate(
    session: OrmSession, target: AggregateTarget, identifier: string, value: string | null,
    sourceTime: string | number, receivedAt: string | number, provenance: string,
  ): Promise<void> {
    if (!this.isSqlite) {
      await session.sql.rawSql('SELECT iot_ensure_aggregate_partition(?)', [receivedAt])
    }
    const json = this.jsonParam()
    // 前一条审计 upsert 已串行化同一绑定、属性和设备时间的并发重放。聚合表允许同毫秒多行，
    // 用现有 provenance 区分绑定、原帧和帧内序号，避免吞掉同一属性的第二次采样。
    const inserted = namedResultOf(await session.sql.rawSql(
      `INSERT INTO iot_aggregate_telemetry(property_id,device_node_id,sampled_at,identifier,value,raw_value,`
      + `quality,source_time,error,configuration_revision,tenant_id,provenance) `
      + `SELECT ?,?,?,?,${json},${json},'OK',?,NULL,?,(SELECT tenant_id FROM iot_node WHERE id = ?),${json} `
      + `WHERE NOT EXISTS (SELECT 1 FROM iot_aggregate_telemetry `
      + `WHERE property_id = ? AND sampled_at = ? AND provenance = ${json}) RETURNING property_id`,
      [target.propertyId, target.ownerId, receivedAt, identifier, value, value, sourceTime, target.revision,
        target.ownerId, provenance, target.propertyId, receivedAt, provenance],
    ))
    if (inserted.rows.length === 0) return
    await session.sql.rawSql(aggregateLatestInsertSql(1, json, { updateOwner: true }),
      [target.propertyId, target.ownerId, receivedAt, identifier, value, value, 'OK', sourceTime, null])
  }

  /** 同步派发本进程尚未发过的样本，并用有界集合挡住提交回执反复失败时的重发。 */
  private publishCommittedSamples(
    route: IngestionRoute,
    samples: readonly TelemetrySampleValue[],
    dispatchId: string | null = null,
  ): void {
    const fresh = samples.filter((sample) => {
      return !this.dispatchedSamples.has(sampleDispatchKey(route.connectionBindingId, sample))
    })
    if (fresh.length === 0) return
    for (const sample of fresh) {
      this.dispatchedSamples.add(sampleDispatchKey(route.connectionBindingId, sample))
    }
    while (this.dispatchedSamples.size > DISPATCHED_SAMPLE_CACHE_LIMIT) {
      const oldest = this.dispatchedSamples.values().next().value
      if (oldest === undefined) break
      this.dispatchedSamples.delete(oldest)
    }
    // 历史设备可能还没有 DEVICE 图节点。规则引擎无法定位设备时只跳过总线，
    // 不能把已经提交的遥测回滚，更不能让后续帧持续被判为接入失败。
    if (route.nodeId === '') return
    emitTelemetrySampleEvent({
      ...(dispatchId === null ? {} : { dispatchId }),
      nodeId: route.nodeId,
      deviceId: route.deviceId,
      tenantId: route.tenantId,
      identifiers: fresh.map((sample) => sample.identifier),
      samples: fresh,
      atMillis: Date.now(),
    })
  }

  private get isSqlite(): boolean {
    return this.db.dialect() === 'sqlite'
  }

  private bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  private jsonParam(): string {
    return new SqlDialect(() => this.db.dialect()).jsonParam('?')
  }

  private timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  /** 兼容调用点：占位符由 `rawSql` / `db.query` 归一，这里不再改语句。 */
  private sql(statement: string): string {
    return statement
  }
}

/**
 * 按路由配置解码一帧。
 *
 * 配置选择与旧 `selectDecodeConfiguration()` 一致：有专有能力键时用连接配置
 * （专有编解码器读自己的参数），通用 JSON 映射读绑定配置。
 */
function decodeRoute(
  route: IngestionRoute,
  payload: string,
  receivedAtMillis: number,
): readonly JsonTelemetryEvent[] {
  if (route.capabilityKey !== null) {
    const events = decodeGatewayTelemetry(route.capabilityKey, payload, route.connectionConfiguration, receivedAtMillis)
    return events.map((event) => ({
      ...event,
      occurredAtEpochMillis: gatewaySampleTime(event.occurredAtEpochMillis),
    }))
  }
  const config = toJsonTelemetryConfig(route.bindingConfiguration)
  return decodeJsonTelemetry(payload, config, receivedAtMillis, { preserveMissingValue: true })
}

/** 专有报文的 Long 在预览可原样输出；落库和总线使用可精确表示的日期毫秒，负数按 JVM 归零。 */
function gatewaySampleTime(value: unknown): number {
  const raw = typeof value === 'number' ? value : jsonTokenText(value)
  const millis = Math.max(0, Number(raw))
  if (!Number.isSafeInteger(millis) || Number.isNaN(new Date(millis).getTime())) {
    throw new TelemetryInputError(`设备时间超出可存储的毫秒范围: ${raw}`)
  }
  return millis
}

/**
 * 把解码层抛出的「输入不合法」翻成 400；其余错误原样上抛。
 *
 * `TelemetryInputError` 对应 Kotlin 的 `require(...)` / `NumberFormatException`，
 * 都是 `IllegalArgumentException` 的子类；`platformError` 不改变消息，只补
 * `kind` / `status`，所以前端看到的文案与旧实现逐字相同。
 */
function inputOrThrow<T>(run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof TelemetryInputError) throw platformError('validation', error.message)
    throw error
  }
}

/** 进程内派发去重上限；普通成功路径也会写，防止回执重试反复派发同一样本。 */
const DISPATCHED_SAMPLE_CACHE_LIMIT = 4096

function sampleDispatchKey(bindingId: string, sample: TelemetrySampleValue): string {
  return [bindingId, sample.identifier, sample.sourceTimeMillis ?? ''].join('\u0000')
}

function jsonObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      // 落到下面统一报错：配置列不是合法 JSON 属于数据缺陷，不能当空对象。
    }
  }
  throw new Error('绑定配置不是合法的 JSON 对象')
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

/** 保留数据库投影的十进制原文；空值不在这里改写，由调用方按语义决定。 */
function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}
