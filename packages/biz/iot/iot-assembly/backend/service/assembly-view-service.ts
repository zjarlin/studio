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
 *
 * ## 为什么这里保留裸 SQL
 *
 * 一次 view 要拼七张表、含 CASE 与动态 IN。`grm-db` 的模型端口 `queries()` 只表达
 * 单表谓词读，所以本文件走原生 `query()`：占位符由 {@link bindingsOf} 按方言生成
 * （PG `$n` / sql.js `?`），雪花号列在 SELECT 里显式 `CAST(... AS TEXT)`（裸 SQL
 * 不经过描述符投影），布尔列用 `FALSE` 字面量。输出别名维持 snake_case。
 *
 * `/assembly/models` 与 `/assembly/capabilities` 由 Controller 直接复用
 * `ComponentCatalogService.models()` 与 `allDrivers()` —— 它们与 Kotlin 的
 * `ModelDocumentStore.list()` / `DeviceClient.protocols()` 同源。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { bindingsOf } from '../sql.ts'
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

/** 收窄连接面：本文件只做只读 join 查询，不给 `transaction` / `writes`。 */
export interface AssemblyDbConnection extends Pick<Db, 'connection' | 'query'> {}

const DEFAULT_POINT_TYPE = 'NUMERIC'

/* 组件/连接/交互/模型三列清单在下方 SQL 里各写一次；列名是物理列名，
 * 与 `backend/entities.ts` 的 `name` 覆盖保持一致（`sourceType → source_type` 等）。 */

@Single()
export class AssemblyViewService {
  constructor(@inject(GRM_DB) private readonly db: AssemblyDbConnection) {}

  /**
   * `GET /iot/{kind}/assembly?id=`。`kind` 决定资产表，`tenantId` 来自请求上下文。
   * 资产不属于当前租户时抛 403（Kotlin `AuthorizationException` / `ValidationException`）。
   */
  async view(kind: 'device' | 'product', id: string, tenantId: number | null): Promise<AssemblyView> {
    const nodeId = await this.ownerNodeId(kind, id, tenantId)
    let b = bindingsOf(this.db)

    // ③ 装配状态（可能没有 —— 那就是一个全新装配）。
    const stateRows = (await this.db.query<AssemblyStateRow>(
      `SELECT s.revision AS revision, s.enabled AS enabled, `
      + `s.protocol_configuration AS protocol_configuration, `
      + `CAST(s.connection_id AS TEXT) AS connection_id `
      + `FROM iot_assembly_state s WHERE CAST(s.owner_id AS TEXT) = ${b.add(nodeId)}`,
      b.bindings,
    )).rows
    const state = stateRows[0]
    const revision = textOrNull(state?.revision) ?? '0'

    // ④ 本体 MODEL / PRODUCT 边。每条 SQL 用独立绑定器，绑定表不能跨查询累积。
    b = bindingsOf(this.db)
    const targetRows = (await this.db.query<TargetRow & { readonly relation: unknown }>(
      `SELECT CAST(r.to_node_id AS TEXT) AS target_id, r.relation AS relation `
      + `FROM base_node_relation r `
      + `WHERE CAST(r.from_node_id AS TEXT) = ${b.add(nodeId)} `
      + `AND r.relation IN ('MODEL', 'PRODUCT')`,
      b.bindings,
    )).rows
    const modelTarget = targetRows.find((row) => row.relation === 'MODEL')
    const productTarget = targetRows.find((row) => row.relation === 'PRODUCT')
    const modelId = nullText(modelTarget?.target_id)
    const productId = productTarget === undefined
      ? undefined
      : await this.sourceIdOfNode(String(productTarget.target_id))

    // ⑤ 组件实例 + 它指向的模型 / 现场连接。
    b = bindingsOf(this.db)
    const componentRows = (await this.db.query<ComponentRow>(
      `SELECT CAST(c.id AS TEXT) AS id, CAST(c.catalog_id AS TEXT) AS catalog_id, `
      + `c.component_key AS component_key, c.instance_key AS instance_key, c.title AS title, `
      + `CAST(m.to_node_id AS TEXT) AS model_id, `
      + `CAST(cn.to_node_id AS TEXT) AS connection_id, `
      + `c.protocol_configuration AS protocol_configuration `
      + `FROM iot_component_instance c `
      + `JOIN iot_node n ON n.id = c.id AND n.archived = FALSE `
      + `JOIN base_node_relation o ON o.to_node_id = c.id AND o.relation = 'COMPONENT' `
      + `LEFT JOIN base_node_relation m ON m.from_node_id = c.id AND m.relation = 'MODEL' `
      + `LEFT JOIN base_node_relation cn ON cn.from_node_id = c.id AND cn.relation = 'COMPONENT_CONNECTION' `
      + `WHERE CAST(o.from_node_id AS TEXT) = ${b.add(nodeId)} `
      + `ORDER BY o.sort ASC, c.component_key ASC, c.instance_key ASC`,
      b.bindings,
    )).rows
    const components: ComponentInstance[] = componentRows.map((row) => {
      const connectionId = nullText(row.connection_id)
      const protocol = asProtocol(parseJson<AssemblyProtocolConfiguration>(row.protocol_configuration))
      const componentId = nullText(row.id)
      return {
        // `id` 是可选的（`string | undefined`）：库里读出来是 `string | null`，
        // 换成「键缺席」而不是 `id: null`（exactOptionalPropertyTypes）。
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
    b = bindingsOf(this.db)
    const connectionRows = (await this.db.query<ConnectionRow>(
      `SELECT CAST(c.id AS TEXT) AS id, c.name AS name, c.driver_id AS driver_id, `
      + `c.protocol_code AS protocol_code, c.connection_string AS connection_string, `
      + `c.timeout_millis AS timeout_millis, c.interval_millis AS interval_millis, c.enabled AS enabled `
      + `FROM iot_connection c `
      + `JOIN base_node_relation o ON o.to_node_id = c.id AND o.relation = 'USES_CONNECTION' `
      + `WHERE CAST(o.from_node_id AS TEXT) = ${b.add(nodeId)} `
      + `ORDER BY o.sort ASC, c.name ASC`,
      b.bindings,
    )).rows
    const connections: ConnectionConfiguration[] = connectionRows.map(connectionViewOf)

    // ⑦ 交互实例：本体（前缀空）+ 每个组件（前缀 `key.instanceKey.`）。
    //    Kotlin 用 CTE + UNION ALL；这里用 CASE 表达式复刻同样的 full_key。
    //    SELECT 里的 CASE 先出现，所以它的参数必须先 add（bindings 按出现顺序编号）。
    const componentIds = componentRows.map((row) => String(row.id))
    b = bindingsOf(this.db)
    const caseNode = b.add(nodeId)
    const fullKey =
      `(CASE WHEN CAST(r.from_node_id AS TEXT) = ${caseNode} THEN '' `
      + `ELSE COALESCE(c.component_key, '') || '.' || COALESCE(c.instance_key, '') || '.' END) || i.identifier`
    const whereNode = b.add(nodeId)
    const componentClause = componentIds.length === 0
      ? ''
      : ` OR CAST(r.from_node_id AS TEXT) IN (${b.many(componentIds)})`
    const interactionRows = (await this.db.query<InteractionRow>(
      `SELECT CAST(i.id AS TEXT) AS id, ${fullKey} AS full_key, `
      + `i.kind AS kind, i.identifier AS identifier `
      + `FROM base_node_relation r `
      + `JOIN iot_interaction_instance i ON i.id = r.to_node_id `
      + `JOIN iot_node n ON n.id = i.id AND n.archived = FALSE `
      + `LEFT JOIN iot_component_instance c ON c.id = r.from_node_id `
      + `WHERE r.relation IN ('PROPERTY', 'ACTION', 'EVENT') `
      + `AND (CAST(r.from_node_id AS TEXT) = ${whereNode}${componentClause}) `
      + `ORDER BY i.kind ASC, i.identifier ASC`,
      b.bindings,
    )).rows
    // ⑧ 点位绑定（含现场连接边）。
    const interactionIds = interactionRows.map((row) => String(row.id))
    const bindings = new Map<string, BindingRow>()
    if (interactionIds.length > 0) {
      b = bindingsOf(this.db)
      const bindingRows = (await this.db.query<BindingRow>(
        `SELECT CAST(r.to_node_id AS TEXT) AS interaction_id, `
        + `CAST(c.to_node_id AS TEXT) AS connection_id, `
        + `b.read_address AS read_address, b.write_address AS write_address, `
        + `b.scale AS scale, b.offset_value AS offset_value, b.quadratic AS quadratic, `
        + `b.configuration AS configuration `
        + `FROM base_node_relation r `
        + `JOIN iot_interaction_binding b ON b.id = r.from_node_id `
        + `LEFT JOIN base_node_relation c ON c.from_node_id = b.id AND c.relation = 'CONNECTION' `
        + `WHERE r.relation = 'INTERACTION' `
        + `AND CAST(r.to_node_id AS TEXT) IN (${b.many(interactionIds)})`,
        b.bindings,
      )).rows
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
    b = bindingsOf(this.db)
    const modelRows = modelIds.length === 0 ? [] : (await this.db.query<ModelRow>(
      `SELECT CAST(m.id AS TEXT) AS id, m.model_key AS model_key, m.version AS version, `
      + `m.title AS title, CAST(m.document AS TEXT) AS document `
      + `FROM iot_model_document m `
      + `JOIN iot_node n ON n.id = m.id `
      + `WHERE CAST(m.id AS TEXT) IN (${b.many(modelIds)}) `
      + `AND n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
      b.bindings,
    )).rows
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
    const b = bindingsOf(this.db)
    // Kotlin 的 `tenant_id IS NOT DISTINCT FROM ?`：租户为空时不过滤，NULL 行始终共享。
    const tenantClause = tenantId === null || tenantId === undefined
      ? ''
      : ` AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`
    const rows = (await this.db.query<ConnectionRow>(
      `SELECT CAST(c.id AS TEXT) AS id, c.name AS name, c.driver_id AS driver_id, `
      + `c.protocol_code AS protocol_code, c.connection_string AS connection_string, `
      + `c.timeout_millis AS timeout_millis, c.interval_millis AS interval_millis, c.enabled AS enabled `
      + `FROM iot_connection c `
      + `JOIN iot_node n ON n.id = c.id AND n.archived = FALSE `
      + `WHERE TRUE${tenantClause} `
      + `ORDER BY c.name ASC LIMIT 1000`,
      b.bindings,
    )).rows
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
    const sourceTable = kind === 'device' ? 'iot_device' : 'iot_product'
    let b = bindingsOf(this.db)

    // ① 资产存在且未删除。
    const asset = (await this.db.query(
      `SELECT CAST(a.id AS TEXT) AS id FROM ${sourceTable} a `
      + `WHERE CAST(a.id AS TEXT) = ${b.add(id)} AND a.deleted = 0`,
      b.bindings,
    )).rows
    if (asset.length === 0) throw businessError(403, '设备或产品不属于当前租户')

    // ② 找到图节点（Kotlin `AssemblyDatabase.owner`）。
    b = bindingsOf(this.db)
    const nodes = (await this.db.query<{ readonly node_id: unknown }>(
      `SELECT CAST(n.id AS TEXT) AS node_id FROM iot_node n `
      + `WHERE n.source_type = ${b.add(sourceTable)} `
      + `AND CAST(n.source_id AS TEXT) = ${b.add(id)} `
      + `AND n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
      b.bindings,
    )).rows
    const nodeValue = nodes[0]?.node_id
    if (nodeValue === undefined || nodeValue === null) {
      throw businessError(403, '设备或产品不属于当前租户')
    }
    return String(nodeValue)
  }

  /** `iot_node.source_id`（PRODUCT 边指向的节点）→ 产品 id。 */
  private async sourceIdOfNode(id: string): Promise<string | undefined> {
    const b = bindingsOf(this.db)
    const rows = (await this.db.query<{ readonly source_id: unknown }>(
      `SELECT CAST(n.source_id AS TEXT) AS source_id FROM iot_node n `
      + `WHERE CAST(n.id AS TEXT) = ${b.add(id)}`,
      b.bindings,
    )).rows
    return nullText(rows[0]?.source_id) ?? undefined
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
