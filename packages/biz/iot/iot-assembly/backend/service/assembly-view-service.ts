/**
 * 装配工作台读侧：`GET /iot/{device,product}/assembly` 的完整 `AssemblyView`。
 *
 * 逐条复刻 Kotlin `AssemblyReader.view()`（含 `AssemblyDatabase.owner/target`、
 * `interactions()`、`bindings()`）：
 *
 * - 资产先按 `iot_device` / `iot_product` 校验存在，再按 `iot_node` 的
 *   `source_type + source_id + archived + tenant_id` 找到图节点；
 * - `MODEL` 边指向本体物模型，`PRODUCT` 边指向产品节点；
 * - 组件实例走 `COMPONENT` 边（owner → 实例）+ `MODEL` 边（实例 → 模型）+
 *   `COMPONENT_CONNECTION` 边（实例 → 连接）；
 * - 点位/动作/事件走 `PROPERTY|ACTION|EVENT` 边（本体或组件 → 交互实例）
 *   加 `INTERACTION` 边（交互实例 → 绑定），绑定的现场连接是 `CONNECTION` 边；
 * - 所有编号列 `CAST(... AS TEXT)` 后再出 HTTP，避免 sql.js 把雪花号舍成 double；
 * - 只用 QueryBuilder + 命名参数，不用 `?`（PostgreSQL 不认）。
 *
 * `/assembly/models` 与 `/assembly/capabilities` 由 Controller 直接复用
 * `ComponentCatalogService.models()` 与 `allDrivers()` —— 它们与 Kotlin 的
 * `ModelDocumentStore.list()` / `DeviceClient.protocols()` 同源。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { repoOf } from '@zjarlin/ts-grm-ext'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { legacyDbOf } from '@zjarlin/ts-grm-ext'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import { businessError } from '@zjarlin/system-api/backend'
import type { ModelRow } from '../model/component-model.ts'
import type {
  AssemblyProtocolConfiguration,
  AssemblyStateRow,
  BindingRow,
  ComponentRow,
  ConnectionRow,
  InteractionRow,
  PointConfiguration,
  TargetRow,
} from '../model/assembly-model.ts'
import type {
  ActionBinding,
  AssemblyConfiguration,
  AssemblyView,
  ComponentInstance,
  ConnectionConfiguration,
  EventBinding,
  ModelDocument,
  PropertyConfiguration,
} from '../../shared/index.ts'

/** 本域只需要连接的这两项；收窄签名避免有人顺手写裸 SQL。 */
export interface AssemblyDbConnection extends Pick<LegacyDbConnection, 'manager' | 'dialect'> {}

const NODE = 'IotNode'
const RELATION = 'BaseNodeRelation'
const INSTANCE = 'IotComponentInstance'
const STATE = 'IotAssemblyState'
const CONNECTION = 'IotConnection'
const INTERACTION = 'IotInteractionInstance'
const BINDING = 'IotInteractionBinding'
const MODEL = 'IotModelDocument'

const DEFAULT_POINT_TYPE = 'NUMERIC'
const INTERACTION_KINDS = ['PROPERTY', 'ACTION', 'EVENT']

@Single()
export class AssemblyViewService {
  private readonly db: AssemblyDbConnection

  /** 连接由容器给（`GRM_DB`），收窄成 `manager()` + `dialect` 两件套。 */
  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  /**
   * `GET /iot/{kind}/assembly?id=`。`kind` 决定资产表，`tenantId` 来自请求上下文。
   * 资产不属于当前租户时抛 403（Kotlin `AuthorizationException` / `ValidationException`）。
   */
  async view(kind: 'device' | 'product', id: string, tenantId: number | null): Promise<AssemblyView> {
    const manager = await this.db.manager()
    const nodeId = await this.ownerNodeId(kind, id, tenantId)
    const nodeParam = bindId(nodeId) ?? nodeId
    const notArchived = { notArchived: false }
    const tenant = { tenantId }

    // ③ 装配状态（可能没有 —— 那就是一个全新装配）。
    const stateRows = await repoOf(manager, STATE)
      .createQueryBuilder('s')
      .select([])
      .addSelect('s.revision', 'revision')
      .addSelect('s.enabled', 'enabled')
      .addSelect('s.protocolConfiguration', 'protocol_configuration')
      .addSelect('CAST(s.connectionId AS TEXT)', 'connection_id')
      .where('CAST(s.ownerId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .getRawMany<AssemblyStateRow>()
    const state = stateRows[0]
    const revision = textOrNull(state?.revision) ?? '0'

    // ④ 本体 MODEL / PRODUCT 边。
    const targetRows = await repoOf(manager, RELATION)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(r.toNodeId AS TEXT)', 'target_id')
      .addSelect('r.relation', 'relation')
      .where('CAST(r.fromNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .andWhere('r.relation IN (:...relations)', { relations: ['MODEL', 'PRODUCT'] })
      .getRawMany<TargetRow & { readonly relation: unknown }>()
    const modelTarget = targetRows.find((row) => row.relation === 'MODEL')
    const productTarget = targetRows.find((row) => row.relation === 'PRODUCT')
    const modelId = nullText(modelTarget?.target_id)
    const productId = productTarget === undefined
      ? undefined
      : await sourceIdOfNode(manager, String(productTarget.target_id))

    // ⑤ 组件实例 + 它指向的模型 / 现场连接。
    const componentRows = await repoOf(manager, INSTANCE)
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .addSelect('CAST(c.catalogId AS TEXT)', 'catalog_id')
      .addSelect('c.componentKey', 'component_key')
      .addSelect('c.instanceKey', 'instance_key')
      .addSelect('c.title', 'title')
      .addSelect('CAST(m.toNodeId AS TEXT)', 'model_id')
      .addSelect('CAST(b.toNodeId AS TEXT)', 'connection_id')
      .addSelect('c.protocolConfiguration', 'protocol_configuration')
      .innerJoin(NODE, 'cn', 'cn.id = c.id AND cn.archived = :notArchived', notArchived)
      .innerJoin(RELATION, 'o', "o.toNodeId = c.id AND o.relation = 'COMPONENT'")
      .innerJoin(RELATION, 'm', "m.fromNodeId = c.id AND m.relation = 'MODEL'")
      .leftJoin(RELATION, 'b', "b.fromNodeId = c.id AND b.relation = 'COMPONENT_CONNECTION'")
      .where('CAST(o.fromNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .orderBy('o.sort', 'ASC')
      .addOrderBy('c.componentKey', 'ASC')
      .addOrderBy('c.instanceKey', 'ASC')
      .getRawMany<ComponentRow>()
    const components: ComponentInstance[] = componentRows.map((row) => {
      const connectionId = nullText(row.connection_id)
      const protocol = asProtocol(parseJson<AssemblyProtocolConfiguration>(row.protocol_configuration))
      const componentId = nullText(row.id)
      return {
        // `id` 是可选的（`string | undefined`）：库里读出来是 `string | null`，
        // 换成「键缺席」而不是 `id: null`，否则与 `ComponentInstance.id?: string`
        // 不相容（exactOptionalPropertyTypes）。
        ...(componentId === null ? {} : { id: componentId }),
        catalogId: nullText(row.catalog_id),
        key: String(row.component_key ?? ''),
        instanceKey: String(row.instance_key ?? ''),
        title: String(row.title ?? ''),
        modelId: String(row.model_id ?? ''),
        ...(connectionId === null ? {} : { connectionId }),
        ...(protocol === null ? {} : { protocol }),
      }
    })

    // ⑥ 本体使用的现场连接（USES_CONNECTION 边）。
    const connectionRows = await repoOf(manager, CONNECTION)
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .addSelect('c.name', 'name')
      .addSelect('c.driverId', 'driver_id')
      .addSelect('c.protocolCode', 'protocol_code')
      .addSelect('c.connectionString', 'connection_string')
      .addSelect('c.timeoutMillis', 'timeout_millis')
      .addSelect('c.intervalMillis', 'interval_millis')
      .addSelect('c.enabled', 'enabled')
      .innerJoin(RELATION, 'o', "o.toNodeId = c.id AND o.relation = 'USES_CONNECTION'")
      .where('CAST(o.fromNodeId AS TEXT) = :nodeId', { nodeId: nodeParam })
      .orderBy('o.sort', 'ASC')
      .addOrderBy('c.name', 'ASC')
      .getRawMany<ConnectionRow>()
    const connections: ConnectionConfiguration[] = connectionRows.map(connectionViewOf)

    // ⑦ 交互实例：本体（前缀空）+ 每个组件（前缀 `key.instanceKey.`）。
    //    Kotlin 用 CTE + UNION ALL；这里用一条带 CASE 的查询复刻同样的 full_key。
    const componentIds = componentRows.map((row) => String(row.id))
    const ownerClause = componentIds.length === 0
      ? 'CAST(r.fromNodeId AS TEXT) = :nodeId'
      : '(CAST(r.fromNodeId AS TEXT) = :nodeId OR CAST(r.fromNodeId AS TEXT) IN (:...componentIds))'
    const interactionRows = await repoOf(manager, RELATION)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(i.id AS TEXT)', 'id')
      .addSelect(
        `(CASE WHEN CAST(r.fromNodeId AS TEXT) = :nodeId THEN '' `
        + `ELSE COALESCE(c.componentKey, '') || '.' || COALESCE(c.instanceKey, '') || '.' END) || i.identifier`,
        'full_key',
      )
      .addSelect('i.kind', 'kind')
      .addSelect('i.identifier', 'identifier')
      .innerJoin(INTERACTION, 'i', 'i.id = r.toNodeId')
      .innerJoin(NODE, 'n', 'n.id = i.id AND n.archived = :notArchived', notArchived)
      .leftJoin(INSTANCE, 'c', 'c.id = r.fromNodeId')
      .where('r.relation IN (:...kinds)', { kinds: INTERACTION_KINDS })
      .andWhere(ownerClause, {
        nodeId: nodeParam,
        ...(componentIds.length === 0 ? {} : { componentIds: componentIds.map((id) => bindId(id) ?? id) }),
      })
      // 不用 addSelect 的 `full_key` 别名排序：TypeORM 对 raw 别名的解析跨版本不稳，
      // 直接按 `kind + identifier` 排，等价于 Kotlin 的 prefix/kind/identifier 次序。
      .orderBy('i.kind', 'ASC')
      .addOrderBy('i.identifier', 'ASC')
      .getRawMany<InteractionRow>()

    // ⑧ 点位绑定（含现场连接边）。
    const interactionIds = interactionRows.map((row) => String(row.id))
    const bindings = new Map<string, BindingRow>()
    if (interactionIds.length > 0) {
      const bindingRows = await repoOf(manager, RELATION)
        .createQueryBuilder('r')
        .select([])
        .addSelect('CAST(r.toNodeId AS TEXT)', 'interaction_id')
        .addSelect('CAST(c.toNodeId AS TEXT)', 'connection_id')
        .addSelect('b.readAddress', 'read_address')
        .addSelect('b.writeAddress', 'write_address')
        .addSelect('b.scale', 'scale')
        .addSelect('b.offsetValue', 'offset_value')
        .addSelect('b.quadratic', 'quadratic')
        .addSelect('b.configuration', 'configuration')
        .innerJoin(BINDING, 'b', 'b.id = r.fromNodeId')
        .leftJoin(RELATION, 'c', "c.fromNodeId = b.id AND c.relation = 'CONNECTION'")
        .where("r.relation = 'INTERACTION'")
        .andWhere('CAST(r.toNodeId AS TEXT) IN (:...interactionIds)', {
          interactionIds: interactionIds.map((id) => bindId(id) ?? id),
        })
        .getRawMany<BindingRow>()
      for (const row of bindingRows) {
        const key = textOrNull(row.interaction_id)
        if (key !== null) bindings.set(key, row)
      }
    }

    const properties: PropertyConfiguration[] = []
    const actions: ActionBinding[] = []
    const events: EventBinding[] = []
    for (const interaction of interactionRows) {
      const binding = bindings.get(String(interaction.id))
      if (binding === undefined) continue
      const key = String(interaction.full_key ?? interaction.identifier ?? '')
      const connectionId = nullText(binding.connection_id)
      if (interaction.kind === 'PROPERTY') {
        // Kotlin 对缺少 CONNECTION 边的绑定直接 requireNotNull 抛错；这里跳过脏行，
        // 避免一条坏数据让整张装配页打不开。
        if (connectionId === null) continue
        const point = parseJson<PointConfiguration>(binding.configuration)
        const readAddress = nullText(binding.read_address)
        const writeAddress = nullText(binding.write_address)
        properties.push({
          id: String(interaction.id),
          key,
          connectionId,
          ...(readAddress === null ? {} : { readAddress }),
          ...(writeAddress === null ? {} : { writeAddress }),
          scale: numberOr(binding.scale, 1),
          offset: numberOr(binding.offset_value, 0),
          quadratic: numberOr(binding.quadratic, 0),
          pointType: point?.pointType || DEFAULT_POINT_TYPE,
          parameters: point?.parameters ?? {},
          historyPrecision: point?.historyPrecision ?? null,
        })
      } else if (interaction.kind === 'ACTION') {
        const parsed = parseJson<Partial<ActionBinding>>(binding.configuration)
        actions.push({
          ...(parsed ?? {}),
          key,
          ...(connectionId === null ? {} : { connectionId }),
          argumentKeys: Array.isArray(parsed?.argumentKeys) ? parsed.argumentKeys : [],
          steps: Array.isArray(parsed?.steps) ? parsed.steps : [],
        } as ActionBinding)
      } else if (interaction.kind === 'EVENT') {
        const parsed = parseJson<Partial<EventBinding>>(binding.configuration)
        events.push({
          ...(parsed ?? {}),
          key,
          ...(connectionId === null ? {} : { connectionId }),
          intervalMillis: numberOr(parsed?.intervalMillis, 5000),
        } as EventBinding)
      }
    }

    // ⑨ 文档：本体 + 各组件引用的模型（去重、租户可见、未归档）。
    const modelIds = [...new Set([
      ...(modelId === null ? [] : [modelId]),
      ...componentRows.map((row) => nullText(row.model_id)).filter((id): id is string => id !== null),
    ])]
    const modelRows = modelIds.length === 0 ? [] : await repoOf(manager, MODEL)
      .createQueryBuilder('m')
      .select([])
      .addSelect('CAST(m.id AS TEXT)', 'id')
      .addSelect('m.modelKey', 'model_key')
      .addSelect('m.version', 'version')
      .addSelect('m.title', 'title')
      .addSelect('CAST(m.document AS TEXT)', 'document')
      .innerJoin(NODE, 'n', 'n.id = m.id')
      .where('CAST(m.id AS TEXT) IN (:...modelIds)', {
        modelIds: modelIds.map((id) => bindId(id) ?? id),
      })
      .andWhere('n.archived = :notArchived', notArchived)
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', tenant)
      .getRawMany<ModelRow>()
    const models: ModelDocument[] = modelRows.map((row) => ({
      id: String(row.id),
      key: String(row.model_key ?? ''),
      version: numberOr(row.version, 1),
      title: String(row.title ?? ''),
      document: String(row.document ?? ''),
    }))

    const coreProtocol = asProtocol(parseJson<AssemblyProtocolConfiguration>(state?.protocol_configuration))
    const configuration: AssemblyConfiguration = {
      expectedRevision: revision,
      ...(modelId === null ? {} : { modelId }),
      ...(productId === undefined ? {} : { productId }),
      components,
      connections,
      properties,
      actions,
      events,
      enabled: boolOf(state?.enabled),
      ...(coreProtocol === null ? {} : { protocol: coreProtocol }),
      connectionId: nullText(state?.connection_id),
    }
    return {
      owner: { kind: kind === 'device' ? 'DEVICE' : 'PRODUCT', id },
      nodeId,
      revision,
      configuration,
      models,
      interactions: interactionRows.map((row) => ({
        id: String(row.id),
        key: String(row.full_key ?? row.identifier ?? ''),
        kind: String(row.kind ?? ''),
      })),
    }
  }

  /**
   * `GET /iot/{kind}/assembly/connections` — Kotlin `AssemblyReader.connections()`。
   *
   * 这是**租户级**的下拉清单，与 `id` 指向的具体资产无关：所有未归档且归属于
   * 当前租户（或共享）的现场连接，按名称排序，最多 1000 条。Kotlin 端点根本未读
   * query 参数；前端 `listConnections()` 传的 `id` 只是沿用了统一的服务签名。
   */
  async availableConnections(tenantId: number | null): Promise<readonly ConnectionConfiguration[]> {
    const manager = await this.db.manager()
    const qb = repoOf(manager, CONNECTION)
      .createQueryBuilder('c')
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .addSelect('c.name', 'name')
      .addSelect('c.driverId', 'driver_id')
      .addSelect('c.protocolCode', 'protocol_code')
      .addSelect('c.connectionString', 'connection_string')
      .addSelect('c.timeoutMillis', 'timeout_millis')
      .addSelect('c.intervalMillis', 'interval_millis')
      .addSelect('c.enabled', 'enabled')
      .innerJoin(NODE, 'n', 'n.id = c.id AND n.archived = :notArchived', { notArchived: false })
      .orderBy('c.name', 'ASC')
      .limit(1000)
    // Kotlin 的 `tenant_id IS NOT DISTINCT FROM ?`：租户为空时不过滤，NULL 行始终共享。
    if (tenantId !== null && tenantId !== undefined) {
      qb.where('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
    }
    const rows = await qb.getRawMany<ConnectionRow>()
    return rows.map(connectionViewOf)
  }

  /**
   * 资产 → 图节点，是所有装配子接口共用的入口校验（Kotlin `AssemblyDatabase.owner`）。
   * 抽成公共方法让运行时查询服务（latest/status/history-page/events/operations）
   * 走同一条租户与归档判定，避免各自实现出不同的 403 口径。
   */
  async ownerNodeId(
    kind: 'device' | 'product',
    id: string,
    tenantId: number | null,
  ): Promise<string> {
    const manager = await this.db.manager()
    const sourceEntity = kind === 'device' ? 'IotDevice' : 'IotProduct'
    const sourceTable = kind === 'device' ? 'iot_device' : 'iot_product'

    // ① 资产存在且未删除。
    const asset = await repoOf(manager, sourceEntity)
      .createQueryBuilder('a')
      .select([])
      .addSelect('CAST(a.id AS TEXT)', 'id')
      .where('CAST(a.id AS TEXT) = :id', { id })
      .andWhere('a.deleted = :notDeleted', { notDeleted: 0 })
      .getRawOne()
    if (asset === undefined) throw businessError(403, '设备或产品不属于当前租户')

    // ② 找到图节点（Kotlin `AssemblyDatabase.owner`）。
    const nodeRows = await repoOf(manager, NODE)
      .createQueryBuilder('n')
      .select([])
      .addSelect('CAST(n.id AS TEXT)', 'node_id')
      .where('n.sourceType = :sourceTable', { sourceTable })
      .andWhere('CAST(n.sourceId AS TEXT) = :id', { id })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawMany<{ readonly node_id: unknown }>()
    const nodeValue = nodeRows[0]?.node_id
    if (nodeValue === undefined || nodeValue === null) {
      throw businessError(403, '设备或产品不属于当前租户')
    }
    return String(nodeValue)
  }
}

// -------------------------------------------------------------------- 工具

/** `ConnectionRow`（DB 原始行）→ 前端 `ConnectionConfiguration`。 */
function connectionViewOf(row: ConnectionRow): ConnectionConfiguration {
  const connectionId = nullText(row.id)
  return {
    ...(connectionId === null ? {} : { id: connectionId }),
    name: String(row.name ?? ''),
    driverId: String(row.driver_id ?? ''),
    protocolCode: String(row.protocol_code ?? ''),
    connectionString: String(row.connection_string ?? ''),
    timeoutMillis: numberOr(row.timeout_millis, 5000),
    intervalMillis: numberOr(row.interval_millis, 5000),
    enabled: boolOf(row.enabled),
  }
}

/** `iot_node.source_id`（PRODUCT 边指向的节点）→ 产品 id。 */
async function sourceIdOfNode(manager: Awaited<ReturnType<AssemblyDbConnection['manager']>>, id: string): Promise<string | undefined> {
  const rows = await repoOf(manager, NODE)
    .createQueryBuilder('n')
    .select([])
    .addSelect('CAST(n.sourceId AS TEXT)', 'source_id')
    .where('CAST(n.id AS TEXT) = :id', { id })
    .getRawMany<{ readonly source_id: unknown }>()
  return nullText(rows[0]?.source_id) ?? undefined
}

/**
 * 库里的协议配置 → 契约里的 `ComponentProtocol`。
 *
 * 两个地址列各自取出一次再判空：`nullText()` 返回 `string | null`，写成
 * `...(nullText(x) === null ? {} : { readAddress: nullText(x) })` 时第二个调用的
 * 类型仍是 `string | null`，`exactOptionalPropertyTypes` 下与 `readAddress?: string`
 * 不相容（TS2375）。
 */
function asProtocol(value: AssemblyProtocolConfiguration | null) {
  if (value === null) return null
  const properties = Array.isArray(value.properties) ? value.properties : []
  return {
    driverId: String(value.driverId ?? ''),
    protocolCode: String(value.protocolCode ?? ''),
    properties: properties.map((point) => {
      const readAddress = nullText(point.readAddress)
      const writeAddress = nullText(point.writeAddress)
      return {
        key: String(point.key ?? ''),
        ...(readAddress === null ? {} : { readAddress }),
        ...(writeAddress === null ? {} : { writeAddress }),
        scale: numberOr(point.scale, 1),
        offset: numberOr(point.offset, 0),
      }
    }),
  }
}

function parseJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null
  const text = typeof value === 'string' ? value.trim() : ''
  if (text.length === 0 || text === '{}' || text === 'null') return null
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as T : null
  } catch {
    return null
  }
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function nullText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function numberOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function boolOf(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}
