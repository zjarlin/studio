/**
 * 组件库（`/iot/component`）的读写服务。
 *
 * 逐字对齐 Kotlin `ComponentCatalog` / `ModelDocumentStore` 的语义：
 * - 租户隔离走 `iot_node.tenant_id`：`NULL`（共享）或 = 当前租户；
 * - 组件与模型的归档标记在 `iot_node.archived`，不在各自的表上；
 * - 组件→模型是 `base_node_relation(relation='MODEL')` 的一条单边（singleLink）；
 * - 模型 key 与组件 key 都由服务端派生，文档发布后不可变；
 * - 跨方言只用 QueryBuilder + 命名参数，不用 `?` 占位符（PG 不认）。
 */
import { createHash } from 'node:crypto'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import type { LegacyManager as EntityManager } from '@zjarlin/ts-grm-ext'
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

/** 本域只需要连接的这三项；收窄签名避免有人顺手写裸 SQL。 */
export interface ComponentDbConnection extends Pick<LegacyDbConnection, 'manager' | 'transaction' | 'dialect'> {}

const CATALOG_ENTITY = 'IotComponentCatalog'
const CATALOG_ALIAS = 'c'
const MODEL_ENTITY = 'IotModelDocument'
const MODEL_ALIAS = 'm'
const NODE_ENTITY = 'IotNode'
const NODE_ALIAS = 'n'
const RELATION_ENTITY = 'BaseNodeRelation'
const RELATION_ALIAS = 'r'
const INSTANCE_ENTITY = 'IotComponentInstance'

const MODEL_EDGE = 'MODEL'
const COMPONENT_KIND = 'COMPONENT_DEFINITION'
const MODEL_KIND = 'MODEL'
const MAX_LIST_LIMIT = 1000

/** `MODEL_REFERENCES`：引用该模型版本的未归档节点数（Kotlin 同名常量）。 */
const MODEL_REFERENCES =
  `(SELECT COUNT(*) FROM base_node_relation ref JOIN iot_node ref_owner ON ref_owner.id = ref.from_node_id `
  + `WHERE ref.to_node_id = ${MODEL_ALIAS}.id AND ref.relation = '${MODEL_EDGE}' AND ref_owner.archived = :notArchived)`

@Single()
export class ComponentCatalogService {
  private readonly db: ComponentDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = legacyDbOf(connection)
  }

  // ---------------------------------------------------------------- 读

  /** `GET /iot/component?keyword=`。 */
  async list(keyword: string | null, tenantId: number | null): Promise<readonly ComponentDefinitionView[]> {
    const manager = await this.db.manager()
    const qb = repoOf(manager, CATALOG_ENTITY)
      .createQueryBuilder(CATALOG_ALIAS)
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .addSelect('c.componentKey', 'component_key')
      .addSelect('c.title', 'title')
      .addSelect('c.protocolConfiguration', 'protocol_configuration')
      .addSelect('CAST(r.toNodeId AS TEXT)', 'model_id')
      .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = c.id')
      .leftJoin(RELATION_ENTITY, RELATION_ALIAS, `r.fromNodeId = c.id AND r.relation = '${MODEL_EDGE}'`)
      .where('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
    if (keyword !== null && keyword.length > 0) {
      const pattern = `%${keyword.trim().toLowerCase()}%`
      qb.andWhere('(LOWER(c.componentKey) LIKE :keyword OR LOWER(c.title) LIKE :keyword)', { keyword: pattern })
    }
    qb.orderBy('c.title', 'ASC').addOrderBy('c.componentKey', 'ASC').limit(MAX_LIST_LIMIT)
    const rows = await qb.getRawMany<ComponentRow>()
    return rows.map(componentViewOf)
  }

  /** `GET /iot/component/models?keyword=&latestOnly=&limit=`。 */
  async models(
    keyword: string | null,
    latestOnly: boolean,
    limit: number,
    tenantId: number | null,
  ): Promise<readonly ModelDocumentView[]> {
    const manager = await this.db.manager()
    const qb = this.modelQuery(manager)
      .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = m.id')
      .where('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
    if (keyword !== null && keyword.length > 0) {
      const pattern = `%${keyword.trim().toLowerCase()}%`
      qb.andWhere('(LOWER(m.modelKey) LIKE :keyword OR LOWER(m.title) LIKE :keyword)', { keyword: pattern })
    }
    if (latestOnly) {
      qb.andWhere(
        `m.version = (SELECT MAX(v.version) FROM iot_model_document v JOIN iot_node vn ON vn.id = v.id `
        + `WHERE v.model_key = m.model_key AND vn.archived = :notArchived `
        + `AND (vn.tenant_id IS NULL OR vn.tenant_id = :tenantId))`,
      )
    }
    qb.orderBy('m.title', 'ASC').addOrderBy('m.modelKey', 'ASC').addOrderBy('m.version', 'DESC')
      .limit(clampLimit(limit))
    const rows = await qb.getRawMany<ModelRow>()
    return rows.map(modelViewOf)
  }

  /** `GET /iot/component/models/{id}`。 */
  async model(id: string, tenantId: number | null): Promise<ModelDocumentView> {
    const manager = await this.db.manager()
    const rows = await this.modelQuery(manager)
      .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = m.id')
      .where('CAST(m.id AS TEXT) = :id', { id })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawMany<ModelRow>()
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
      const manager = session.manager()
      // 版本号按 (model_key, 租户) 取 MAX+1；共享 NULL 不与具体租户共用版本。
      const versionRows = await repoOf(manager, MODEL_ENTITY)
        .createQueryBuilder(MODEL_ALIAS)
        .select('COALESCE(MAX(m.version), 0) + 1', 'next')
        .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = m.id')
        .where('m.modelKey = :key', { key: input.key })
        .andWhere(tenantId === null ? 'n.tenantId IS NULL' : 'n.tenantId = :tenantId', { tenantId })
        .getRawOne<{ readonly next: unknown }>()
      const version = Number(versionRows?.next ?? 1)

      // 文档里的 id 改写成本平台 URN。
      definition.id = `urn:iot:model:${id}`
      const normalized = JSON.stringify(definition)
      const digest = createHash('sha256').update(normalized, 'utf8').digest('hex')

      await repoOf(manager, NODE_ENTITY).insert({
        id: boundId,
        kind: MODEL_KIND,
        tenantId: tenantId === null ? null : tenantId,
        archived: false,
        createTime: currentTimestamp(),
      })
      await repoOf(manager, MODEL_ENTITY).insert({
        id: boundId,
        modelKey: input.key,
        version,
        title,
        document: normalized,
        digest,
        createdAt: currentTimestamp(),
      })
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
      const manager = session.manager()
      const node = bindId(id) ?? id
      const rows = await repoOf(manager, NODE_ENTITY)
        .createQueryBuilder(NODE_ALIAS)
        .select([])
        .addSelect('n.tenantId', 'tenant_id')
        .where('CAST(n.id AS TEXT) = :id', { id: node })
        .andWhere('n.archived = :notArchived', { notArchived: false })
        .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
        .getRawOne<{ readonly tenant_id: unknown }>()
      if (rows === undefined) throw businessError(400, '物模型版本不存在')
      if (tenantId !== null && rows.tenant_id === null) {
        throw businessError(400, '共享模型只能由所属租户删除')
      }
      const modelRows = await this.modelQuery(manager)
        .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = m.id')
        .where('CAST(m.id AS TEXT) = :id', { id: node })
        .andWhere('n.archived = :notArchived', { notArchived: false })
        .getRawMany<ModelRow>()
      const model = modelRows[0]
      if (model === undefined) throw businessError(400, '物模型版本不存在')
      const used = Number(model.reference_count ?? 0)
      if (used > 0) {
        throw businessError(400, `该模型版本仍被 ${used} 个产品、设备或组件引用，请先解除引用并保存配置`)
      }
      await repoOf(manager, NODE_ENTITY)
        .createQueryBuilder()
        .update()
        .set({ archived: true })
        .where('CAST(id AS TEXT) = :id', { id: node })
        .execute()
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
      const manager = session.manager()
      // 取模型（未归档 + 租户可见），拿 model.key / title 与文档做点位校验。
      const model = await this.modelRow(manager, input.modelId, tenantId)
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

      const isUpdate = input.id !== undefined && input.id !== null
        && input.id.length > 0 && !input.id.startsWith('draft:')
      const id = isUpdate ? input.id! : legacyIdGenerator.next()
      const boundId = bindId(id) ?? id

      if (isUpdate) {
        await repoOf(manager, CATALOG_ENTITY).update(
          { id: boundId },
          { componentKey: key, title, protocolConfiguration: protocolJson, updatedAt: currentTimestamp() },
        )
      } else {
        await repoOf(manager, NODE_ENTITY).insert({
          id: boundId, kind: COMPONENT_KIND,
          tenantId: tenantId === null ? null : tenantId,
          archived: false, createTime: currentTimestamp(),
        })
        await repoOf(manager, CATALOG_ENTITY).insert({
          id: boundId, componentKey: key, title,
          protocolConfiguration: protocolJson,
          createdAt: currentTimestamp(), updatedAt: currentTimestamp(),
        })
      }
      // singleLink：先删该组件的 MODEL 边，再插一条指向本次模型。
      // DELETE 在 PG 上不能用别名列引用，改用物理列名（与 asset-write 一致）。
      await repoOf(manager, RELATION_ENTITY)
        .createQueryBuilder()
        .delete()
        .where('from_node_id = :fromId', { fromId: boundId })
        .andWhere('relation = :relation', { relation: MODEL_EDGE })
        .execute()
      const edgeNo = legacyIdGenerator.next()
      const edgeId = bindId(edgeNo) ?? String(edgeNo)
      await repoOf(manager, RELATION_ENTITY).insert({
        id: edgeId,
        fromNodeId: boundId,
        // `model.id` 是 `unknown`（原始行）：`bindId()` 只收 string|number，
        // 所以先按 `String()` 归一。雪花号在这里已经是 CAST(... AS TEXT) 的产物，
        // 二次 `Number()` 会丢精度，`bindId` 的字符串分支也正好原样返回。
        toNodeId: bindId(String(model.id)),
        relation: MODEL_EDGE,
        graphId: null,
        graphVersion: 1,
        slot: '',
        createTime: currentTimestamp(),
      } as Record<string, unknown>)
      return id
    })
    return this.componentById(id, tenantId)
  }

  /** `DELETE /iot/component/{id}` —— 仍被引用则拒绝，否则软删节点。 */
  async remove(id: string, tenantId: number | null): Promise<{ readonly deleted: true }> {
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const node = bindId(id) ?? id
      const owned = await repoOf(manager, NODE_ENTITY)
        .createQueryBuilder(NODE_ALIAS)
        .select([])
        .addSelect('CAST(n.id AS TEXT)', 'id')
        .where('CAST(n.id AS TEXT) = :id', { id })
        .andWhere('n.archived = :notArchived', { notArchived: false })
        .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
        .getRawOne()
      if (owned === undefined) throw businessError(400, '组件不存在')
      const usedRows = await repoOf(manager, INSTANCE_ENTITY)
        .createQueryBuilder('i')
        .select('COUNT(*)', 'used')
        .where('i.catalogId = :id', { id: node })
        .andWhere('i.archived = :notArchived', { notArchived: false })
        .getRawOne<{ readonly used: unknown }>()
      const used = Number(usedRows?.used ?? 0)
      if (used > 0) {
        throw businessError(400, `该组件仍被 ${used} 个产品清单或设备装配引用，请先取消勾选并保存`)
      }
      await repoOf(manager, NODE_ENTITY).update({ id: node }, { archived: true })
    })
    return { deleted: true }
  }

  // ---------------------------------------------------------------- 私有

  /** 物模型投影（不含 join / where，由调用方拼）。 */
  private modelQuery(manager: EntityManager) {
    return repoOf(manager, MODEL_ENTITY)
      .createQueryBuilder(MODEL_ALIAS)
      .select([])
      .addSelect('CAST(m.id AS TEXT)', 'id')
      .addSelect('m.modelKey', 'model_key')
      .addSelect('m.version', 'version')
      .addSelect('m.title', 'title')
      .addSelect('CAST(m.document AS TEXT)', 'document')
      .addSelect(MODEL_REFERENCES, 'reference_count')
  }

  /** 单组件读取（保存后回读用），带 MODEL 边与租户过滤。 */
  private async componentById(id: string, tenantId: number | null): Promise<ComponentDefinitionView> {
    const manager = await this.db.manager()
    const rows = await repoOf(manager, CATALOG_ENTITY)
      .createQueryBuilder(CATALOG_ALIAS)
      .select([])
      .addSelect('CAST(c.id AS TEXT)', 'id')
      .addSelect('c.componentKey', 'component_key')
      .addSelect('c.title', 'title')
      .addSelect('c.protocolConfiguration', 'protocol_configuration')
      .addSelect('CAST(r.toNodeId AS TEXT)', 'model_id')
      .leftJoin(RELATION_ENTITY, RELATION_ALIAS, `r.fromNodeId = c.id AND r.relation = '${MODEL_EDGE}'`)
      .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = c.id')
      .where('CAST(c.id AS TEXT) = :id', { id })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawMany<ComponentRow>()
    const row = rows[0]
    if (row === undefined) throw businessError(400, '组件不存在')
    return componentViewOf(row)
  }

  /** 取模型行（含 model_key/title/document），供 save 校验点位与派生 key。 */
  private async modelRow(manager: EntityManager, id: string, tenantId: number | null): Promise<ModelRow> {
    const rows = await this.modelQuery(manager)
      .innerJoin(NODE_ENTITY, NODE_ALIAS, 'n.id = m.id')
      .where('CAST(m.id AS TEXT) = :id', { id })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawMany<ModelRow>()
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
