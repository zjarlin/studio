/**
 * 组件库（`/iot/component`）的读写服务。
 *
 * 逐字对齐 Kotlin `ComponentCatalog` / `ModelDocumentStore` 的语义：
 * - 租户隔离走 `iot_node.tenant_id`：`NULL`（共享）或 = 当前租户；
 * - 组件与模型的归档标记在 `iot_node.archived`，不在各自的表上；
 * - 组件→模型是 `base_node_relation(relation='MODEL')` 的一条单边（singleLink）；
 * - 模型 key 与组件 key 都由服务端派生，文档发布后不可变；
 *
 * ## 端口分工
 *
 * 组件列表 / 模型列表 / 引用数都是多表 join + 子查询，`queries()` 表达不了，
 * 走 `query()` 裸 SQL（占位符由 {@link bindingsOf} 生成、雪花号显式 CAST）；
 * 单主键表的写走 `saveNamedOnSession()`，MODEL 边的增删走 `deletesIn()` /
 * `insertsIn()`（按描述符，属性名落列名）。事务内读统一走 `session.query()`，
 * 保证「读到的快照」与「写」在同一条连接上。
 */
import { createHash } from 'node:crypto'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  escapeLikeValue,
  saveNamedOnSession,
  type Db,
  type OrmSession,
} from '@zjarlin/grm-db/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import { bindingsOf } from '../sql.ts'
import type {
  ComponentDefinitionView,
  ComponentRow,
  ComponentSaveInput,
  ModelDocumentView,
  ModelPublishInput,
  ModelRow,
  ProtocolConfiguration,
  ProtocolPoint,
} from '../model/component-model.ts'

/** 本域的连接面：裸 SQL 读 + 按描述符写 + 事务。 */
export interface ComponentDbConnection extends Pick<
  Db,
  'connection' | 'query' | 'transaction' | 'modelNamed' | 'deletesIn' | 'insertsIn'
> {}

const CATALOG_ENTITY = 'IotComponentCatalog'
const MODEL_ENTITY = 'IotModelDocument'
const NODE_ENTITY = 'IotNode'
const RELATION_ENTITY = 'BaseNodeRelation'

const MODEL_EDGE = 'MODEL'
const COMPONENT_KIND = 'COMPONENT_DEFINITION'
const MODEL_KIND = 'MODEL'
const MAX_LIST_LIMIT = 1000

/**
 * 物模型投影 + `MODEL_REFERENCES`（引用该模型版本的未归档节点数，Kotlin 同名常量）。
 * 不含 join / where，由调用方接 `JOIN iot_node n …` 与条件。
 *
 * `CAST(m.document AS TEXT)` 是裸 SQL 必须自己写的：模型端口会按描述符给 bigint
 * 加 cast，但 JSONB → TEXT 这一条本来就要显式写（两种方言都接受）。
 */
function modelSelect(): string {
  return `SELECT CAST(m.id AS TEXT) AS id, m.model_key AS model_key, `
    + `m.version AS version, m.title AS title, CAST(m.document AS TEXT) AS document, `
    + `(SELECT COUNT(*) FROM base_node_relation ref `
    + `JOIN iot_node ref_owner ON ref_owner.id = ref.from_node_id `
    + `WHERE ref.to_node_id = m.id AND ref.relation = '${MODEL_EDGE}' `
    + `AND ref_owner.archived = FALSE) AS reference_count `
    + `FROM iot_model_document m`
}

@Single()
export class ComponentCatalogService {
  constructor(@inject(GRM_DB) private readonly db: ComponentDbConnection) {}

  // ---------------------------------------------------------------- 读

  /** `GET /iot/component?keyword=`。 */
  async list(keyword: string | null, tenantId: number | null): Promise<readonly ComponentDefinitionView[]> {
    const b = bindingsOf(this.db)
    // 占位符按 SQL 里的出现顺序生成：租户条件在前，关键词条件在后。
    const tenant = b.add(tenantId)
    // 关键词里的 `%` / `_` / `\` 先转义，避免用户输入被当成通配表达式；
    // `ESCAPE '\'` 对 PG 是显式写出默认值，对 sql.js 是补上它缺的转义符。
    const keywordClause = keyword !== null && keyword.length > 0
      ? ` AND (LOWER(c.component_key) LIKE ${b.add(`%${escapeLikeValue(keyword.trim().toLowerCase())}%`)} ESCAPE '\\'`
        + ` OR LOWER(c.title) LIKE ${b.add(`%${escapeLikeValue(keyword.trim().toLowerCase())}%`)} ESCAPE '\\')`
      : ''
    const rows = (await this.db.query<ComponentRow>(
      `SELECT CAST(c.id AS TEXT) AS id, c.component_key AS component_key, c.title AS title, `
      + `c.protocol_configuration AS protocol_configuration, `
      + `CAST(r.to_node_id AS TEXT) AS model_id `
      + `FROM iot_component_catalog c `
      + `JOIN iot_node n ON n.id = c.id `
      + `LEFT JOIN base_node_relation r ON r.from_node_id = c.id AND r.relation = '${MODEL_EDGE}' `
      + `WHERE n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${tenant})${keywordClause} `
      + `ORDER BY c.title ASC, c.component_key ASC LIMIT ${MAX_LIST_LIMIT}`,
      b.bindings,
    )).rows
    return rows.map(componentViewOf)
  }

  /** `GET /iot/component/models?keyword=&latestOnly=&limit=`。 */
  async models(
    keyword: string | null,
    latestOnly: boolean,
    limit: number,
    tenantId: number | null,
  ): Promise<readonly ModelDocumentView[]> {
    const b = bindingsOf(this.db)
    // 同一个租户值在 WHERE 与 latestOnly 子查询里各出现一次，共用一个占位符。
    const tenant = b.add(tenantId)
    let where = `WHERE n.archived = FALSE AND (n.tenant_id IS NULL OR n.tenant_id = ${tenant})`
    if (keyword !== null && keyword.length > 0) {
      // 与 list() 同一转义口径；两个占位符共用同一份已转义的模式。
      const pattern = `%${escapeLikeValue(keyword.trim().toLowerCase())}%`
      where += ` AND (LOWER(m.model_key) LIKE ${b.add(pattern)} ESCAPE '\\'`
        + ` OR LOWER(m.title) LIKE ${b.add(pattern)} ESCAPE '\\')`
    }
    if (latestOnly) {
      where += ` AND m.version = (SELECT MAX(v.version) FROM iot_model_document v `
        + `JOIN iot_node vn ON vn.id = v.id `
        + `WHERE v.model_key = m.model_key AND vn.archived = FALSE `
        + `AND (vn.tenant_id IS NULL OR vn.tenant_id = ${tenant}))`
    }
    const rows = (await this.db.query<ModelRow>(
      `${modelSelect()} JOIN iot_node n ON n.id = m.id ${where} `
      + `ORDER BY m.title ASC, m.model_key ASC, m.version DESC LIMIT ${b.add(clampLimit(limit))}`,
      b.bindings,
    )).rows
    return rows.map(modelViewOf)
  }

  /** `GET /iot/component/models/{id}`。 */
  async model(id: string, tenantId: number | null): Promise<ModelDocumentView> {
    const b = bindingsOf(this.db)
    const rows = (await this.db.query<ModelRow>(
      `${modelSelect()} JOIN iot_node n ON n.id = m.id `
      + `WHERE CAST(m.id AS TEXT) = ${b.add(id)} AND n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
      b.bindings,
    )).rows
    const row = rows[0]
    if (row === undefined) throw businessError(400, '物模型版本不存在')
    return modelViewOf(row)
  }

  // ---------------------------------------------------------------- 写

  /** `POST /iot/component/models` —— 发布新版本（key 合法、document 是 MODEL）。 */
  async publishModel(input: ModelPublishInput, tenantId: number | null): Promise<ModelDocumentView> {
    if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(input.key)) {
      throw businessError(400, '模型键格式不合法')
    }
    const definition = parseObject(input.document, '模型文档格式不合法')
    const kind = definition.kind
    if (kind !== undefined && kind !== 'MODEL') {
      throw businessError(400, '模型库接收 Thing Model，设备 TD 由装配导出')
    }
    const title = typeof definition.title === 'string' && definition.title.length > 0
      ? definition.title
      : input.key

    const id = legacyIdGenerator.next()
    const boundId = bindId(id) ?? id
    await this.db.transaction(async (session) => {
      const b = bindingsOf(this.db)
      // 版本号按 (model_key, 租户) 取 MAX+1；共享 NULL 不与具体租户共用版本。
      const versionRows = (await session.query<{ readonly next: unknown }>(
        `SELECT COALESCE(MAX(m.version), 0) + 1 AS next FROM iot_model_document m `
        + `JOIN iot_node n ON n.id = m.id `
        + `WHERE m.model_key = ${b.add(input.key)} `
        + (tenantId === null ? `AND n.tenant_id IS NULL` : `AND n.tenant_id = ${b.add(tenantId)}`),
        b.bindings,
      )).rows
      const version = Number(versionRows[0]?.next ?? 1)

      // 文档里的 id 改写成本平台 URN。
      definition.id = `urn:iot:model:${id}`
      const normalized = JSON.stringify(definition)
      const digest = createHash('sha256').update(normalized, 'utf8').digest('hex')
      const now = currentTimestamp()
      const write = saveNamedOnSession(this.db, session)
      await write(NODE_ENTITY, {
        id: boundId,
        kind: MODEL_KIND,
        tenantId,
        archived: false,
        createTime: now,
      }, { root: 'INSERT' })
      await write(MODEL_ENTITY, {
        id: boundId,
        modelKey: input.key,
        version,
        title,
        document: normalized,
        digest,
        createdAt: now,
      }, { root: 'INSERT' })
    })
    return this.model(id, tenantId)
  }

  /**
   * `DELETE /iot/{device,product}/assembly/models/{id}` —— Kotlin `ModelDocumentStore.delete()`。
   *
   * 与组件删除不同：引用数是 `base_node_relation(relation='MODEL')` 的入边，
   * 且共享模型（tenant_id NULL）只允许所属租户删（这里tenantId 为空时不拦）。
   */
  async removeModel(id: string, tenantId: number | null): Promise<{ readonly deleted: true }> {
    await this.db.transaction(async (session) => {
      let b = bindingsOf(this.db)
      const node = bindId(id) ?? id
      const owned = (await session.query<{ readonly tenant_id: unknown }>(
        `SELECT n.tenant_id AS tenant_id FROM iot_node n `
        + `WHERE CAST(n.id AS TEXT) = ${b.add(node)} AND n.archived = FALSE `
        + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
        b.bindings,
      )).rows
      const row = owned[0]
      if (row === undefined) throw businessError(400, '物模型版本不存在')
      if (tenantId !== null && row.tenant_id === null) {
        throw businessError(400, '共享模型只能由所属租户删除')
      }
      b = bindingsOf(this.db)
      const modelRows = (await session.query<ModelRow>(
        `${modelSelect()} JOIN iot_node n ON n.id = m.id `
        + `WHERE CAST(m.id AS TEXT) = ${b.add(node)} AND n.archived = FALSE`,
        b.bindings,
      )).rows
      const model = modelRows[0]
      if (model === undefined) throw businessError(400, '物模型版本不存在')
      const used = Number(model.reference_count ?? 0)
      if (used > 0) {
        throw businessError(400, `该模型版本仍被 ${used} 个产品、设备或组件引用，请先解除引用并保存配置`)
      }
      await saveNamedOnSession(this.db, session)(NODE_ENTITY, {
        id: node,
        archived: true,
      }, { root: 'UPDATE' })
    })
    return { deleted: true }
  }

  /** `POST /iot/component` —— 新建/更新组件定义。 */
  async save(input: ComponentSaveInput, tenantId: number | null): Promise<ComponentDefinitionView> {
    const protocol = input.protocol
    const driver = protocol?.driverId?.trim() ?? ''
    if (driver.length === 0) throw businessError(400, '请选择组件协议')
    if ((protocol.protocolCode ?? '').trim().length === 0) {
      throw businessError(400, '协议标识不能为空')
    }

    const id = await this.db.transaction(async (session) => {
      // 取模型（未归档 + 租户可见），拿 model.key / title 与文档做点位校验。
      const model = await this.modelRow(session, input.modelId, tenantId)
      const definition = parseObject(model.document, '物模型文档格式不合法')
      // 物模型是 WoT 文档：属性是 `properties` 对象的键，不存在 `interactions` 数组。
      // 与装配侧 `protocol-instantiation.ts` / Kotlin `ThingModels.parse()` 同口径。
      const properties = isRecord(definition.properties) ? definition.properties : {}
      for (const point of protocol.properties ?? []) {
        if (!Object.prototype.hasOwnProperty.call(properties, point.key)) {
          throw businessError(400, `属性不在物模型中：${point.key}`)
        }
        const schema = properties[point.key]
        if (!isRecord(schema)) throw businessError(400, `属性定义不合法：${point.key}`)
        // readOnly 只限制写、writeOnly 只限制读，不能反过来用。
        const readable = schema.writeOnly !== true
        const writable = schema.readOnly !== true
        const hasRead = typeof point.readAddress === 'string' && point.readAddress.trim().length > 0
        const hasWrite = typeof point.writeAddress === 'string' && point.writeAddress.trim().length > 0
        if (!hasRead && !hasWrite) throw businessError(400, `请填写点位地址：${point.key}`)
        if (hasRead && !readable) throw businessError(400, `该属性不支持读取：${point.key}`)
        if (hasWrite && !writable) throw businessError(400, `该属性不支持写入：${point.key}`)
      }

      const title = input.title?.trim() || String(model.title)
      const key = componentKey(`${protocol.protocolCode}-${model.model_key}`)
      const protocolJson = JSON.stringify(normalizeProtocol(protocol))
      const now = currentTimestamp()

      const isUpdate = input.id !== undefined && input.id !== null
        && input.id.length > 0 && !input.id.startsWith('draft:')
      const id = isUpdate ? input.id! : legacyIdGenerator.next()
      const boundId = bindId(id) ?? id
      const write = saveNamedOnSession(this.db, session)

      if (isUpdate) {
        await write(CATALOG_ENTITY, {
          id: boundId,
          componentKey: key,
          title,
          protocolConfiguration: protocolJson,
          updatedAt: now,
        }, { root: 'UPDATE' })
      } else {
        await write(NODE_ENTITY, {
          id: boundId,
          kind: COMPONENT_KIND,
          tenantId,
          archived: false,
          createTime: now,
        }, { root: 'INSERT' })
        await write(CATALOG_ENTITY, {
          id: boundId,
          componentKey: key,
          title,
          protocolConfiguration: protocolJson,
          createdAt: now,
          updatedAt: now,
        }, { root: 'INSERT' })
      }
      // singleLink：先删该组件的 MODEL 边，再插一条指向本次模型。
      await this.db.deletesIn(session, RELATION_ENTITY).where({
        fromNodeId: boundId,
        relation: MODEL_EDGE,
      })
      const edgeNo = legacyIdGenerator.next()
      await this.db.insertsIn(session, RELATION_ENTITY).values([{
        id: bindId(edgeNo) ?? String(edgeNo),
        fromNodeId: boundId,
        // `model.id` 来自裸 SQL 的 CAST(... AS TEXT)，已经是十进制字符串；
        // 不再二次 Number()，否则 19 位雪花号会被舍成 double。
        toNodeId: String(model.id),
        relation: MODEL_EDGE,
        graphId: null,
        graphVersion: 1,
        slot: '',
        createTime: now,
      }])
      return id
    })
    return this.componentById(id, tenantId)
  }

  /** `DELETE /iot/component/{id}` —— 仍被引用则拒绝，否则软删节点。 */
  async remove(id: string, tenantId: number | null): Promise<{ readonly deleted: true }> {
    await this.db.transaction(async (session) => {
      let b = bindingsOf(this.db)
      const node = bindId(id) ?? id
      const owned = (await session.query(
        `SELECT CAST(n.id AS TEXT) AS id FROM iot_node n `
        + `WHERE CAST(n.id AS TEXT) = ${b.add(id)} AND n.archived = FALSE `
        + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
        b.bindings,
      )).rows
      if (owned.length === 0) throw businessError(400, '组件不存在')
      b = bindingsOf(this.db)
      const usedRows = (await session.query<{ readonly used: unknown }>(
        `SELECT COUNT(*) AS used FROM iot_component_instance i `
        + `WHERE i.catalog_id = ${b.add(node)} AND i.archived = FALSE`,
        b.bindings,
      )).rows
      const used = Number(usedRows[0]?.used ?? 0)
      if (used > 0) {
        throw businessError(400, `该组件仍被 ${used} 个产品清单或设备装配引用，请先取消勾选并保存`)
      }
      await saveNamedOnSession(this.db, session)(NODE_ENTITY, {
        id: node,
        archived: true,
      }, { root: 'UPDATE' })
    })
    return { deleted: true }
  }

  // ---------------------------------------------------------------- 私有

  /** 单组件读取（保存后回读用），带 MODEL 边与租户过滤。 */
  private async componentById(id: string, tenantId: number | null): Promise<ComponentDefinitionView> {
    const b = bindingsOf(this.db)
    const rows = (await this.db.query<ComponentRow>(
      `SELECT CAST(c.id AS TEXT) AS id, c.component_key AS component_key, c.title AS title, `
      + `c.protocol_configuration AS protocol_configuration, `
      + `CAST(r.to_node_id AS TEXT) AS model_id `
      + `FROM iot_component_catalog c `
      + `LEFT JOIN base_node_relation r ON r.from_node_id = c.id AND r.relation = '${MODEL_EDGE}' `
      + `JOIN iot_node n ON n.id = c.id `
      + `WHERE CAST(c.id AS TEXT) = ${b.add(id)} AND n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
      b.bindings,
    )).rows
    const row = rows[0]
    if (row === undefined) throw businessError(400, '组件不存在')
    return componentViewOf(row)
  }

  /** 取模型行（含 model_key/title/document），供 save 校验点位与派生 key。 */
  private async modelRow(session: OrmSession, id: string, tenantId: number | null): Promise<ModelRow> {
    const b = bindingsOf(this.db)
    const rows = (await session.query<ModelRow>(
      `${modelSelect()} JOIN iot_node n ON n.id = m.id `
      + `WHERE CAST(m.id AS TEXT) = ${b.add(id)} AND n.archived = FALSE `
      + `AND (n.tenant_id IS NULL OR n.tenant_id = ${b.add(tenantId)})`,
      b.bindings,
    )).rows
    const row = rows[0]
    if (row === undefined) throw businessError(400, '物模型版本不存在')
    return row
  }
}

// -------------------------------------------------------------------- 工具

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 500
  return Math.max(1, Math.min(MAX_LIST_LIMIT, Math.trunc(limit)))
}

function componentViewOf(row: ComponentRow): ComponentDefinitionView {
  return {
    id: String(row.id),
    key: String(row.component_key ?? ''),
    title: String(row.title ?? ''),
    modelId: String(row.model_id ?? ''),
    protocol: parseProtocol(row.protocol_configuration),
  }
}

function modelViewOf(row: ModelRow): ModelDocumentView {
  const count = Number(row.reference_count)
  const view: ModelDocumentView = {
    id: String(row.id),
    key: String(row.model_key ?? ''),
    version: Number(row.version),
    title: String(row.title ?? ''),
    document: String(row.document ?? ''),
  }
  return Number.isFinite(count) ? { ...view, referenceCount: count } : view
}

function parseProtocol(value: unknown): ProtocolConfiguration {
  return normalizeProtocol(parseObject(value, '组件协议格式不合法') as unknown as ProtocolConfiguration)
}

function normalizeProtocol(value: ProtocolConfiguration): ProtocolConfiguration {
  const points: readonly ProtocolPoint[] = (value.properties ?? []).map((point) => ({
    key: String(point.key ?? ''),
    ...(point.readAddress === undefined || point.readAddress === null ? {} : { readAddress: point.readAddress }),
    ...(point.writeAddress === undefined || point.writeAddress === null ? {} : { writeAddress: point.writeAddress }),
    scale: Number.isFinite(point.scale) ? Number(point.scale) : 1,
    offset: Number.isFinite(point.offset) ? Number(point.offset) : 0,
  }))
  return {
    driverId: String(value.driverId ?? ''),
    protocolCode: String(value.protocolCode ?? ''),
    properties: points,
  }
}

function parseObject(value: unknown, message: string): Record<string, unknown> {
  if (value === null || value === undefined) throw businessError(400, message)
  try {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object')
    return parsed as Record<string, unknown>
  } catch {
    throw businessError(400, message)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** `componentKey()`：与 Kotlin 同口径，非法字符转下划线、前导数字补下划线、截断 64。 */
function componentKey(source: string): string {
  const cleaned = source.trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^-+|-+$/g, '')
  if (cleaned.length === 0) return 'component'
  const stable = /^\d/.test(cleaned) ? `_${cleaned}` : cleaned
  return stable.slice(0, 64)
}
