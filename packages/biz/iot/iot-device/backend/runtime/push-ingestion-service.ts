/**
 * 推送接入的通用服务：把「连接绑定 + 一帧原始报文」解码成属性事件并写入
 * `iot_telemetry` / `iot_telemetry_latest`（旧 JVM `InboundThingModelIngestionService`）。
 *
 * ## 为什么写旧的两张表而不是聚合表
 *
 * 绑定表（`iot_driver_binding` / `iot_thing_binding`）是旧协议接入域的配置，
 * 它们指向 `iot_thing_model`，没有 `iot_interaction_instance` 图身份。聚合表
 * `iot_aggregate_telemetry` 的主键是 `property_id`（必须已有交互实例），原始帧
 * 绑定不一定有；硬造一个 property 等于把两条数据通道混在一起。旧 JVM 的读侧
 * （`iot-collection/CollectionQueryService`）也读 `iot_telemetry`，所以这里按旧
 * 契约落表，等协议接入域整体退役时两张表一起处理。
 *
 * ## 与旧实现的差异（有意缩小，且都写进台账）
 *
 * - 专有编解码（`capabilityKey` 非空，例如 `SIXIN_WG`）在 TS 侧还没有编解码器
 *   注册表；这里明确报「专有编解码能力未迁移」，不伪造空结果。
 * - 通用 JSON 映射只接受 `capabilityKey` 为空或空串的绑定。
 * - 载荷按 `payloadEncoding` 解码后交给通用映射；MQTT 帧是原始字节，按 UTF-8
 *   文本进入（与旧 JVM `frame.payload.decodeToString()` 同口径）。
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
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import {
  decodeJsonTelemetry,
  decodePayloadText,
  listCapabilities,
  TelemetryInputError,
  type JsonTelemetryConfig,
  type JsonTelemetryMapping,
} from '@zjarlin/iot-driver-ui/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'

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
  readonly deviceId: string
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

/**
 * 入站服务。
 *
 * 连接面只取 `dialect` / `query` / `transaction`：写入需要事务，且 `?::jsonb` 与
 * 毫秒整数按方言分支 —— 与 `RuntimeTelemetryStore` 同一收窄理由。
 */
@Single()
export class PushIngestionService {
  private readonly db: Pick<Db, 'dialect' | 'query' | 'transaction'>

  /**
   * 容器形态由 `@inject(GRM_DB)` 给连接；运行时/用例要自己传一个收窄后的连接
   * （`PushIngestionRuntime` 拿的是同一个 `Db`，测试用内存库适配器）。
   */
  constructor(@inject(GRM_DB) connection: Pick<Db, 'dialect' | 'query' | 'transaction'>) {
    this.db = connection
  }

  /**
   * HTTP 网关回调：按 `sourceNodeKey` 找到设备，再取它全部启用的绑定。
   *
   * 设备键匹配与旧实现一致：`device_key = ? OR CAST(id AS TEXT) = ?`，只认
   * `deleted = 0`，多行取 id 最小的一行。找不到时明确报错（不静默返回 0 条）。
   */
  async ingest(request: PushIngestionRequest): Promise<PushIngestionResult> {
    const device = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(id AS TEXT) AS id FROM iot_device `
      + `WHERE (device_key = ? OR CAST(id AS TEXT) = ?) AND deleted = ? ORDER BY id LIMIT 1`,
    ), [request.sourceNodeKey, request.sourceNodeKey, 0])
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
  ): Promise<PushIngestionResult> {
    const binding = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(owner_node_id AS TEXT) AS owner_node_id, CAST(tenant_id AS TEXT) AS tenant_id `
      + `FROM iot_driver_binding WHERE CAST(id AS TEXT) = ? AND deleted = ? AND status = ?`,
    ), [connectionBindingId, 0, 1])
    const row = binding.rows[0]
    if (row === undefined) {
      throw platformError('validation', `连接绑定不存在或已停用: ${connectionBindingId}`)
    }
    const routes = await this.routesByOwner(
      String(row.owner_node_id),
      textOrNull(row.tenant_id),
      connectionBindingId,
    )
    return await this.ingestRoutes(routes, channel, payload, payloadEncoding, attributes)
  }

  private async ingestRoutes(
    routes: readonly IngestionRoute[],
    channel: string,
    payload: string,
    payloadEncoding: string,
    attributes: Readonly<Record<string, string>>,
  ): Promise<PushIngestionResult> {
    const results: PushIngestionEventResult[] = []
    let decodedCount = 0
    // 与旧 JVM 一致：先把载荷按编码解成文本，再交给解码器。
    // 编码/报文形状错误是 `TelemetryInputError`，统一翻成 400。
    const text = inputOrThrow(() => decodePayloadText(payload, payloadEncoding))
    for (const route of routes) {
      const decoded = inputOrThrow(() => decodeRoute(route, text))
      decodedCount += decoded.length
      const identifiers = await this.propertyIdentifiers(route.thingModelId)
      const accepted: Array<(typeof decoded)[number]> = []
      for (const event of decoded) {
        const identifier = event.thingIdentifier
        if (identifier === '') {
          results.push({
            eventType: event.eventType,
            thingIdentifier: identifier,
            accepted: false,
            reason: '解码结果缺少属性标识',
          })
          continue
        }
        if (!identifiers.has(identifier)) {
          results.push({
            eventType: event.eventType,
            thingIdentifier: identifier,
            accepted: false,
            reason: '属性不属于绑定物模型',
          })
          continue
        }
        results.push({ eventType: event.eventType, thingIdentifier: identifier, accepted: true })
        accepted.push(event)
      }
      await this.persist(route, accepted)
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
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(tb.thing_model_id AS TEXT) AS thing_model_id, `
      + `tb.capability_key AS binding_capability_key, tb.configuration AS binding_configuration, `
      + `CAST(db.id AS TEXT) AS connection_binding_id, db.capability_key AS connection_capability_key, `
      + `db.configuration AS connection_configuration `
      + `FROM iot_thing_binding tb JOIN iot_driver_binding db ON db.id = tb.connection_binding_id `
      + `WHERE CAST(tb.owner_node_id AS TEXT) = ? AND tb.deleted = ? AND tb.status = ? `
      + `AND db.deleted = ? AND db.status = ? `
      + (connectionBindingId === undefined ? '' : 'AND CAST(db.id AS TEXT) = ? ')
      + `ORDER BY tb.id`,
    ), connectionBindingId === undefined
      ? [ownerNodeId, 0, 1, 0, 1]
      : [ownerNodeId, 0, 1, 0, 1, connectionBindingId])
    if (rows.rows.length === 0) {
      throw platformError('validation', '设备尚未配置可用的物模型接入映射')
    }
    return rows.rows.map((row) => {
      const binding = jsonObject(row.binding_configuration)
      return {
        deviceId: ownerNodeId,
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
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT CAST(n.tenant_id AS TEXT) AS tenant_id FROM iot_node n `
      + `WHERE n.source_type = ? AND CAST(n.source_id AS TEXT) = ? AND n.archived = ? ORDER BY n.id LIMIT 1`,
    ), ['iot_device', deviceId, this.bool(false)])
    const value = textOrNull(rows.rows[0]?.tenant_id)
    return value === null || value === '' ? null : value
  }

  /** 物模型里 `type='1'`（属性）的标识集合；事件/服务标识不能当遥测写。 */
  private async propertyIdentifiers(thingModelId: string): Promise<ReadonlySet<string>> {
    const rows = await this.db.query<Record<string, unknown>>(this.sql(
      `SELECT identifier FROM iot_thing_model WHERE CAST(id AS TEXT) = ? AND deleted = ? AND type = ?`,
    ), [thingModelId, 0, '1'])
    return new Set(rows.rows.map((row) => text(row.identifier)).filter((item) => item !== ''))
  }

  /**
   * 写历史与最新值。一个路由一次事务：旧实现也是「每条路由一个连接 + 一个事务」。
   *
   * `received_at` 用数据库缺省（PG `clock_timestamp()`，SQLite 列缺省），
   * 历史表的 `sampled_at` 用设备时间（缺失时取接收时刻，由解码器保证）。
   */
  private async persist(
    route: IngestionRoute,
    events: readonly ReturnType<typeof decodeRoute>[number][],
  ): Promise<void> {
    if (events.length === 0) return
    await this.db.transaction(async (session) => {
      for (const event of events) {
        const sampledAt = this.timeValue(event.occurredAtEpochMillis)
        // PG 的分区函数是 per-row 的：先确保当月分区存在，再插入。
        if (!this.isSqlite) {
          await session.query(this.sql('SELECT iot_ensure_telemetry_partition(?)'), [sampledAt])
        }
        const value = JSON.stringify(event.value ?? null)
        await session.query(this.sql(
          `INSERT INTO iot_telemetry(sampled_at,binding_id,tenant_id,device_id,identifier,value,raw_value,`
          + `quality,error) VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?) `
          + `ON CONFLICT(sampled_at,binding_id,identifier) DO UPDATE SET `
          + `tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id, value = EXCLUDED.value, `
          + `raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error`,
        ), [
          sampledAt, route.connectionBindingId, route.tenantId, route.deviceId,
          event.thingIdentifier, value, value, 'OK', null,
        ])
        await session.query(this.sql(
          `INSERT INTO iot_telemetry_latest(binding_id,tenant_id,device_id,identifier,sampled_at,value,`
          + `raw_value,quality,error) VALUES (?,?,?,?,?,${this.jsonParam()},${this.jsonParam()},?,?) `
          + `ON CONFLICT(binding_id,identifier) DO UPDATE SET `
          + `sampled_at = EXCLUDED.sampled_at, tenant_id = EXCLUDED.tenant_id, `
          + `device_id = EXCLUDED.device_id, value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, `
          + `quality = EXCLUDED.quality, error = EXCLUDED.error `
          + `WHERE iot_telemetry_latest.sampled_at <= EXCLUDED.sampled_at`,
        ), [
          route.connectionBindingId, route.tenantId, route.deviceId, event.thingIdentifier,
          sampledAt, value, value, 'OK', null,
        ])
      }
    })
  }

  private get isSqlite(): boolean {
    return this.db.dialect() === 'sqlite'
  }

  private bool(value: boolean): boolean | number {
    return this.isSqlite ? (value ? 1 : 0) : value
  }

  private jsonParam(): string {
    return this.isSqlite ? '?' : '?::jsonb'
  }

  private timeValue(millis: number): string | number {
    return this.isSqlite ? millis : new Date(millis).toISOString()
  }

  /** PG 的 `QueryRunner` 不替换 `?`，这里显式转成 `$n`；SQLite 原样。 */
  private sql(statement: string): string {
    if (this.isSqlite) return statement
    let index = 0
    return statement.replace(/\?/g, () => `$${++index}`)
  }
}

/**
 * 按路由配置解码一帧。
 *
 * 配置选择与旧 `selectDecodeConfiguration()` 一致：有专有能力键时用连接配置
 * （专有编解码器读自己的参数），通用 JSON 映射读绑定配置。
 */
function decodeRoute(route: IngestionRoute, payload: string): readonly ReturnType<typeof decodeJsonTelemetry>[number][] {
  if (route.capabilityKey !== null && route.capabilityKey !== '') {
    // 旧 `DriverCatalog.requireBinding()`：键不存在 → IllegalArgumentException（400）。
    // 键存在但 TS 侧还没有对应编解码器 → 迁移缺口，必须是 500，不能告诉网关
    // 「你的配置错了」。
    if (!listCapabilities().some((capability) => capability.capabilityKey === route.capabilityKey)) {
      throw new TelemetryInputError(`专有编解码能力不存在: ${route.capabilityKey}`)
    }
    throw new Error(`专有编解码能力未迁移: ${route.capabilityKey}`)
  }
  const config = toJsonTelemetryConfig(route.bindingConfiguration)
  return decodeJsonTelemetry(payload, config).filter((event) => {
    // 与旧 `acceptsDecodedEvent()` 同口径：绑定声明的来源设备/属性标识是过滤条件，
    // 通用映射自身已经按映射表产出来源键，这里再按绑定声明收一次。
    if (route.sourceNodeKey !== null && event.sourceNodeKey !== route.sourceNodeKey) return false
    if (route.thingIdentifier !== null && event.thingIdentifier !== route.thingIdentifier) return false
    return event.eventType === 'PROPERTY_REPORTED'
  })
}

/**
 * 把绑定配置收窄成 `JsonTelemetryConfig`。
 *
 * 入站与预览共用这一份解析，避免「预览能解、运行时不能解」这种只有上线后才发现的
 * 双口径。缺字段属于配置错误，不能用默认值掩盖：静默补默认值会让接入看起来成功
 * 却永远解出 0 条。
 */
export function toJsonTelemetryConfig(config: Record<string, unknown>): JsonTelemetryConfig {
  const recordsPath = stringOrNull(config.recordsPath)
  const sourcePath = stringOrNull(config.sourcePath)
  const sourceNumberPattern = stringOrNull(config.sourceNumberPattern)
  if (recordsPath === null) throw new Error('物模型接入配置缺少 recordsPath')
  if (sourcePath === null) throw new Error('物模型接入配置缺少 sourcePath')
  if (sourceNumberPattern === null) throw new Error('物模型接入配置缺少 sourceNumberPattern')
  const mappings = Array.isArray(config.mappings)
    ? config.mappings.filter(isMapping).map(mappingOf)
    : []
  const singleMapping = singleMappingOf(config)
  return {
    recordsPath,
    sourcePath,
    sourceNumberPattern,
    ...(stringOrNull(config.timestampPath) === null ? {} : { timestampPath: stringOrNull(config.timestampPath) as string }),
    ...(stringOrNull(config.timestampUnit) === null
      ? {}
      : { timestampUnit: stringOrNull(config.timestampUnit) as JsonTelemetryConfig['timestampUnit'] }),
    ...(typeof config.zoneOffsetHours === 'number' ? { zoneOffsetHours: config.zoneOffsetHours } : {}),
    ...(Array.isArray(config.ignoredSources)
      ? { ignoredSources: config.ignoredSources.filter((item): item is string => typeof item === 'string') }
      : {}),
    // 单属性模式由面板写 `sourceIndex` + `valuePath`；旧配置只有这两项没有
    // `mappings` 时按同一编号合成一条区间，等价于旧前端 `syncGenericMapping()`。
    ...(mappings.length > 0
      ? { mappings }
      : singleMapping === null ? {} : { mappings: [singleMapping] }),
  }
}

/** 单属性模式的存量配置：`sourceIndex` + `valuePath`，没有 `mappings`。 */
function singleMappingOf(config: Record<string, unknown>): JsonTelemetryMapping | null {
  const sourceIndex = integerOf(config.sourceIndex)
  const valuePath = stringOrNull(config.valuePath)
  if (sourceIndex === null || valuePath === null) return null
  return {
    indexMin: sourceIndex,
    indexMax: sourceIndex,
    sourceNodeKey: stringOrNull(config.sourceNodeKey) ?? '',
    identifierPrefix: '',
    ...(stringOrNull(config.thingIdentifier) === null
      ? {}
      : { identifier: stringOrNull(config.thingIdentifier) as string }),
    valuePath,
  }
}

/**
 * 单属性模式里的编号：只接受安全整数 `number` 或十进制整数文本。
 *
 * 不用 `Number(value)`：它会把 `''` / `'  '` 变成 `0`、把 `true` 变成 `1`、
 * 把 `'12.0'` 变成 `12`，于是配置写错时预览与入站都仍「成功」，只是解到了
 * 另一个属性。布尔、空串、小数、对象一律当作「没有可用单属性映射」。
 */
function integerOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

type RawMapping = Record<string, unknown>

function isMapping(value: unknown): value is RawMapping {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function mappingOf(value: RawMapping): NonNullable<JsonTelemetryConfig['mappings']>[number] {
  return {
    indexMin: Number(value.indexMin ?? 0),
    indexMax: Number(value.indexMax ?? 0),
    ...(typeof value.indexSubtract === 'number' ? { indexSubtract: value.indexSubtract } : {}),
    sourceNodeKey: stringOrNull(value.sourceNodeKey) ?? '',
    identifierPrefix: stringOrNull(value.identifierPrefix) ?? '',
    ...(typeof value.identifierWidth === 'number' ? { identifierWidth: value.identifierWidth } : {}),
    ...(stringOrNull(value.identifier) === null ? {} : { identifier: stringOrNull(value.identifier) as string }),
    valuePath: stringOrNull(value.valuePath) ?? '',
  }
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
