/**
 * 装配工作台写侧：`PUT /iot/{device,product}/assembly?id=`（Kotlin `AssemblyWriter.save()`）。
 *
 * 一次保存就是一张小图的原子重建，顺序与 Kotlin 一致：
 *   乐观锁 → 组件库回填 → MODEL/PRODUCT 单边 → 组件实例 → 现场连接 →
 *   组件连接边 → 交互实例/绑定 → iot_assembly_state(revision+1) → 回读。
 *
 * 与 Kotlin 的差异（有意为之，且不影响前端契约）：
 * - 不实现 PG advisory lock / FOR UPDATE；事务与 revision 校验已挡住常规并发写。
 * - 不实现 `client.validate()` 的设备试读；TS 宿主没有设备运行时。
 * - 不实现协议模板自动补点：前端保存时提交的是**完整** configuration（含
 *   properties/actions/events），数据此时已由前端向导展开，无需再展开一次。
 * - 连接内容变更时不给其它引用该连接的装配自增 revision（Kotlin 会做），
 *   避免跨装配的隐式乐观锁失效；本装配自身的 revision 照常 +1。
 *
 * 所有编号以十进制字符串写入（`bindId`），避免 sql.js 把雪花号舍成 double。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { legacyDbOf, repoOf } from '@zjarlin/ts-grm-ext'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/grm-db/backend'
import type { LegacyDbConnection } from '@zjarlin/ts-grm-ext'
import type { LegacyManager as EntityManager } from '@zjarlin/ts-grm-ext'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import type {
  AssemblyConfiguration,
  AssemblyView,
  ComponentInstance,
  ComponentProtocol,
  ConnectionConfiguration,
} from '../../shared/index.ts'
import { allDrivers } from '../driver-catalog.ts'
import { AssemblyViewService } from './assembly-view-service.ts'
import { instantiateProtocols, loadModelLookup } from './protocol-instantiation.ts'

const NODE = 'IotNode'
const RELATION = 'BaseNodeRelation'
const STATE = 'IotAssemblyState'
const COMPONENT = 'IotComponentInstance'
const CONNECTION = 'IotConnection'
const INTERACTION = 'IotInteractionInstance'
const BINDING = 'IotInteractionBinding'
const LATEST = 'IotAggregateLatest'
const CATALOG = 'IotComponentCatalog'
const DEVICE = 'IotDevice'

const MODEL_EDGE = 'MODEL'
const PRODUCT_EDGE = 'PRODUCT'
const COMPONENT_EDGE = 'COMPONENT'
const COMPONENT_CONNECTION_EDGE = 'COMPONENT_CONNECTION'
const USES_CONNECTION_EDGE = 'USES_CONNECTION'
const INTERACTION_EDGE = 'INTERACTION'
const CONNECTION_EDGE = 'CONNECTION'
const INTERACTION_KINDS = ['PROPERTY', 'ACTION', 'EVENT'] as const

type Kind = 'device' | 'product'
type InteractionKind = typeof INTERACTION_KINDS[number]

/** 仅服务端内部使用的组件：补上解析出的图节点 id。 */
interface ResolvedComponent extends ComponentInstance {
  nodeId: string
}

/** 写侧需要事务；读侧回读复用 `AssemblyViewService`。 */
export interface AssemblyWriteDbConnection extends Pick<LegacyDbConnection, 'manager' | 'transaction' | 'dialect'> {}

interface DesiredInteraction {
  readonly ownerNodeId: string
  readonly kind: InteractionKind
  readonly identifier: string
  readonly key: string
  readonly suppliedId?: string
  readonly connectionId?: string | null
  readonly binding: Record<string, unknown>
  readonly readAddress?: string | null
  readonly writeAddress?: string | null
  readonly scale: number
  readonly offset: number
  readonly quadratic: number
}

interface PriorInteraction {
  readonly id: string
  readonly ownerNodeId: string
  readonly kind: string
  readonly identifier: string
}

interface Row {
  readonly [key: string]: unknown
}

@Single()
export class AssemblyWriteService {
  private readonly db: AssemblyWriteDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = legacyDbOf(connection)
  }

  /** `PUT /assembly`：保存成功返回新的完整 `AssemblyView`（与 Kotlin 一致）。 */
  async save(
    kind: Kind,
    id: string,
    input: AssemblyConfiguration,
    tenantId: number | null,
  ): Promise<AssemblyView> {
    input = {
      ...input,
      components: input.components ?? [],
      connections: input.connections ?? [],
      properties: input.properties ?? [],
      actions: input.actions ?? [],
      events: input.events ?? [],
    }
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const node = await this.ownerNode(manager, kind, id, tenantId)
      const nodeParam = bindId(node) ?? node

      const stateRow = await repoOf(manager, STATE)
        .createQueryBuilder('s')
        .select([])
        .addSelect('s.revision', 'revision')
        .where('CAST(s.ownerId AS TEXT) = :node', { node: nodeParam })
        .getRawOne<Row>()
      const currentRevision = textOrNull(stateRow?.revision) ?? '0'
      if (currentRevision !== String(input.expectedRevision ?? '0')) {
        throw businessError(400, '装配已被修改，请刷新后重试')
      }

      const components = await this.resolveComponents(manager, input.components, tenantId)
      // 协议模板补点（Kotlin `AssemblyWriter.save()` 的 `assemblyProtocols()`）：
      // 模型页写的是 protocol.properties，接入页读的是 properties；设备绑连接后
      // 在这里把模板点位补进现场点位，地址/倍率/偏移才会出现在接入页。
      const modelLookup = await loadModelLookup(
        manager,
        [input.modelId, ...components.map((component) => component.modelId)],
        tenantId,
      )
      input = {
        ...input,
        properties: instantiateProtocols(kind, input, components, allDrivers(), modelLookup),
      }
      const productNode = input.productId === undefined || input.productId === null || input.productId === ''
        ? null
        : await this.ownerNode(manager, 'product', input.productId, tenantId)
      if (kind === 'product' && input.enabled) throw businessError(400, '产品模板不能启用实际设备采集')
      if (input.enabled && productNode === null) throw businessError(400, '启用采集前请指定产品')
      if (input.components.length > 100 || input.connections.length > 100) {
        throw businessError(400, '组件或连接数量超出上限')
      }

      // 首次保存时把 owner 的共享节点落到当前租户（Kotlin Writer :52）。
      if (currentRevision === '0' && tenantId !== null) {
        await repoOf(manager, NODE)
          .createQueryBuilder()
          .update()
          .set({ tenantId })
          .where('CAST(id AS TEXT) = :node', { node: nodeParam })
          .andWhere('tenant_id IS NULL')
          .execute()
      }

      await this.singleLink(manager, node, cleanId(input.modelId), MODEL_EDGE)
      await this.singleLink(manager, node, productNode, PRODUCT_EDGE)

      const componentNodes = await this.saveComponents(manager, node, components, tenantId)
      const connectionIds = await this.saveConnections(manager, node, input.connections, tenantId)
      for (let index = 0; index < components.length; index++) {
        const component = components[index]!
        const localId = component.connectionId
        await this.singleLink(
          manager,
          componentNodes[index]!,
          localId === undefined || localId === null || localId === ''
            ? null
            : connectionIds.get(localId) ?? null,
          COMPONENT_CONNECTION_EDGE,
        )
      }

      await this.saveInteractions(
        manager, node, componentNodes, components, input, connectionIds, tenantId,
      )

      if (input.enabled === true) {
        const activeConnections = new Set<string>()
        input.connections.forEach((connection, index) => {
          if (connection.enabled !== true) return
          const target = connectionIds.get(cleanId(connection.id) ?? `draft:connection:${index}`)
          if (target !== undefined) activeConnections.add(target)
        })
        const hasReadablePoint = (input.properties ?? []).some((property) => {
          const local = cleanId(property.connectionId)
          const target = local === null ? undefined : connectionIds.get(local)
          return target !== undefined && activeConnections.has(target)
            && typeof property.readAddress === 'string' && property.readAddress.trim().length > 0
        })
        if (!hasReadablePoint) {
          throw businessError(400, '启用采集前请配置至少一个可读点位和启用的连接')
        }
      }

      const coreConnection = cleanId(input.connectionId)
      const boundCore = coreConnection === null ? null : connectionIds.get(coreConnection) ?? null
      if (coreConnection !== null && boundCore === null) {
        throw businessError(400, '本体连接不在当前装配中')
      }

      const protocolJson = input.protocol === undefined || input.protocol === null
        ? null
        : JSON.stringify(input.protocol)
      const revision = Number(currentRevision) + 1
      const exists = await repoOf(manager, STATE)
        .createQueryBuilder('s')
        .select([])
        .addSelect('s.revision', 'revision')
        .where('CAST(s.ownerId AS TEXT) = :node', { node: nodeParam })
        .getRawOne<Row>()
      if (exists === undefined) {
        await repoOf(manager, STATE).insert({
          ownerId: nodeParam,
          revision,
          enabled: input.enabled === true,
          protocolConfiguration: protocolJson,
          connectionId: bindId(boundCore),
        })
      } else {
        await repoOf(manager, STATE)
          .createQueryBuilder()
          .update()
          .set({
            revision,
            enabled: input.enabled === true,
            protocolConfiguration: protocolJson,
            connectionId: bindId(boundCore),
          })
          .where('CAST(owner_id AS TEXT) = :node', { node: nodeParam })
          .execute()
      }
    })
    return this.views.view(kind, id, tenantId)
  }

  /** `POST /iot/{kind}/assembly/stop`：停用采集并自增 revision（Kotlin `AssemblyWriter.stop()`）。 */
  async stop(kind: Kind, id: string, tenantId: number | null): Promise<AssemblyView> {
    await this.db.transaction(async (session) => {
      const manager = session.manager()
      const node = await this.ownerNode(manager, kind, id, tenantId)
      const nodeParam = bindId(node) ?? node
      const stateRow = await repoOf(manager, STATE)
        .createQueryBuilder()
        .select([])
        .addSelect('revision', 'revision')
        .where('CAST(owner_id AS TEXT) = :node', { node: nodeParam })
        .getRawOne<Row>()
      const revision = Number(textOrNull(stateRow?.revision) ?? '0') + 1
      await repoOf(manager, STATE)
        .createQueryBuilder()
        .update()
        .set({ enabled: false, revision })
        .where('CAST(owner_id AS TEXT) = :node', { node: nodeParam })
        .execute()
    })
    return this.views.view(kind, id, tenantId)
  }

  /**
   * `POST /iot/device/assembly/apply-product`：把产品模板的装配复制到设备。
   *
   * Kotlin `AssemblyWriter.applyProduct()` 的语义是「读产品视图 → 派生一份设备配置
   * → 走与 `save()` 完全相同的乐观锁与整图重建」，不是只改设备表上的 product_id。
   * `expectedRevision` 比的是**设备装配** revision（新设备为 "0"），不是产品/设备
   * 的更新时间派生串。组件实例 id / 现场连接 / 点位动作事件一律不带过去。
   */
  async applyProduct(
    kind: Kind,
    id: string,
    input: { readonly productId: string; readonly expectedRevision: string },
    tenantId: number | null,
  ): Promise<AssemblyView> {
    if (kind !== 'device') throw businessError(400, '产品模板只能应用到设备')
    const source = await this.views.view('product', input.productId, tenantId)
    if (source.configuration.connections.length > 0) {
      throw businessError(400, '该产品仍有旧现场连接，请先完成组件模板迁移，不能复制端点或凭据')
    }
    const configuration: AssemblyConfiguration = {
      ...source.configuration,
      expectedRevision: input.expectedRevision,
      productId: input.productId,
      enabled: false,
      components: source.configuration.components.map((component) => {
        // 复制模板时清掉来源的组件 id（那是产品侧的节点号）：`id` 可选，
        // 所以是「把键删掉」，不能写 `id: undefined`（exactOptionalPropertyTypes）。
        const { id: _sourceId, ...rest } = component
        return { ...rest, connectionId: null }
      }),
      connections: [],
      properties: [],
      actions: [],
      events: [],
      connectionId: null,
    }
    const view = await this.save(kind, id, configuration, tenantId)
    // 列表页仍读遗留列 `iot_device.product_id`；图边已由 save() 写入，这里同步一次，
    // 免得「装配里已归属产品、列表产品列还是空」。放在 save() 之后，乐观锁失败时不会误写。
    await repoOf(this.db.manager(), DEVICE)
      .createQueryBuilder()
      .update()
      .set({
        productId: bindId(input.productId) ?? input.productId,
        updateTime: currentTimestamp(),
      })
      .where('CAST(id AS TEXT) = :id', { id: bindId(id) ?? id })
      .execute()
    return view
  }

  // ------------------------------------------------------------------ owner

  /** 与 `AssemblyViewService.ownerNodeId()` 同口径，但在事务的 manager 上执行。 */
  private async ownerNode(
    manager: EntityManager,
    kind: Kind,
    id: string,
    tenantId: number | null,
  ): Promise<string> {
    const sourceEntity = kind === 'device' ? 'IotDevice' : 'IotProduct'
    const sourceTable = kind === 'device' ? 'iot_device' : 'iot_product'
    const asset = await repoOf(manager, sourceEntity)
      .createQueryBuilder('a')
      .select([])
      .addSelect('CAST(a.id AS TEXT)', 'id')
      .where('CAST(a.id AS TEXT) = :id', { id })
      .andWhere('a.deleted = :notDeleted', { notDeleted: 0 })
      .getRawOne()
    if (asset === undefined) throw businessError(403, '设备或产品不属于当前租户')
    const rows = await repoOf(manager, NODE)
      .createQueryBuilder('n')
      .select([])
      .addSelect('CAST(n.id AS TEXT)', 'node_id')
      .where('n.sourceType = :sourceTable', { sourceTable })
      .andWhere('CAST(n.sourceId AS TEXT) = :id', { id })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawMany<Row>()
    const value = rows[0]?.node_id
    if (value === undefined || value === null) throw businessError(403, '设备或产品不属于当前租户')
    return String(value)
  }

  // ------------------------------------------------------------- components

  /** Kotlin `ComponentCatalog.resolve()`：按 catalogId 回填 key/title/model/protocol。 */
  private async resolveComponents(
    manager: EntityManager,
    values: readonly ComponentInstance[],
    tenantId: number | null,
  ): Promise<readonly ResolvedComponent[]> {
    const slots = new Set<string>()
    const resolved: ResolvedComponent[] = []
    for (const value of values) {
      const catalogId = cleanId(value.catalogId)
      const entry = catalogId === null || catalogId.startsWith('draft:')
        ? null
        : await repoOf(manager, CATALOG)
          .createQueryBuilder('c')
          .select([])
          .addSelect('c.componentKey', 'component_key')
          .addSelect('c.title', 'title')
          .addSelect('CAST(r.toNodeId AS TEXT)', 'model_id')
          .addSelect('c.protocolConfiguration', 'protocol_configuration')
          .innerJoin(NODE, 'n', 'n.id = c.id AND n.archived = :notArchived', { notArchived: false })
          .leftJoin(RELATION, 'r', `r.fromNodeId = c.id AND r.relation = '${MODEL_EDGE}'`)
          .where('CAST(c.id AS TEXT) = :id', { id: catalogId })
          .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
          .getRawOne<Row>()
      if (catalogId !== null && !catalogId.startsWith('draft:') && entry === undefined) {
        throw businessError(400, '组件不存在')
      }
      const key = entry === undefined || entry === null
        ? String(value.key ?? '')
        : String(entry.component_key ?? '')
      const instanceKey = String(value.instanceKey ?? '').trim().length > 0
        ? String(value.instanceKey)
        : nextInstanceKey(key, slots)
      const slot = `${key}.${instanceKey}`
      if (slots.has(slot)) throw businessError(400, '组件实例键不能重复')
      slots.add(slot)
      const protocol = entry === undefined || entry === null
        ? value.protocol ?? null
        : parseJson<ComponentProtocol>(entry.protocol_configuration)
      resolved.push({
        ...value,
        key,
        instanceKey,
        title: entry === undefined || entry === null ? String(value.title ?? '') : String(entry.title ?? ''),
        modelId: entry === undefined || entry === null
          ? String(value.modelId ?? '')
          : String(entry.model_id ?? ''),
        protocol,
        nodeId: '',
      })
    }
    return resolved
  }

  /** Kotlin `AssemblyComponents.saveComponents()`：组件实例与 COMPONENT 边。 */
  private async saveComponents(
    manager: EntityManager,
    owner: string,
    values: readonly ResolvedComponent[],
    tenantId: number | null,
  ): Promise<readonly string[]> {
    const previousRows = await repoOf(manager, RELATION)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(r.toNodeId AS TEXT)', 'id')
      .where('CAST(r.fromNodeId AS TEXT) = :owner', { owner: bindId(owner) ?? owner })
      .andWhere('r.relation = :relation', { relation: COMPONENT_EDGE })
      .getRawMany<Row>()
    const previous = new Set(previousRows.map((row) => String(row.id ?? '')))

    const ids: string[] = []
    for (const value of values) {
      const supplied = cleanId(value.id)
      const existing = supplied !== null && !supplied.startsWith('draft:') && previous.has(supplied)
        ? supplied
        : null
      const nodeId = existing ?? await createNode(manager, 'COMPONENT', owner, tenantId)
      const catalogId = cleanId(value.catalogId)
      const fields = {
        componentKey: String(value.key ?? ''),
        instanceKey: String(value.instanceKey ?? ''),
        title: String(value.title ?? ''),
        protocolConfiguration: value.protocol === undefined || value.protocol === null
          ? null
          : JSON.stringify(value.protocol),
        catalogId: catalogId === null || catalogId.startsWith('draft:') ? null : catalogId,
        archived: false,
      }
      await upsertRow(manager, COMPONENT, nodeId, fields)
      await this.singleLink(manager, nodeId, cleanId(value.modelId), MODEL_EDGE)
      ids.push(nodeId)
      value.nodeId = nodeId
    }

    await this.deleteEdges(manager, { from: owner, relation: COMPONENT_EDGE })
    for (let index = 0; index < ids.length; index++) {
      await insertEdge(manager, owner, ids[index]!, COMPONENT_EDGE, {
        slot: `${values[index]!.key}.${values[index]!.instanceKey}`,
        sort: index,
      })
    }
    const removed = [...previous].filter((id) => !ids.includes(id))
    for (const id of removed) {
      await repoOf(manager, COMPONENT)
        .createQueryBuilder()
        .update()
        .set({ archived: true })
        .where('CAST(id AS TEXT) = :id', { id })
        .execute()
      await this.archiveNode(manager, id)
    }
    return ids
  }

  // ------------------------------------------------------------- connections

  /** Kotlin `AssemblyConnections.saveConnections()`：连接行 + USES_CONNECTION 边。 */
  private async saveConnections(
    manager: EntityManager,
    owner: string,
    values: readonly ConnectionConfiguration[],
    tenantId: number | null,
  ): Promise<Map<string, string>> {
    const localIds = new Set<string>()
    const result = new Map<string, string>()
    const nodeIds: string[] = []
    for (let index = 0; index < values.length; index++) {
      const value = values[index]!
      const localId = cleanId(value.id) ?? `draft:connection:${index}`
      if (localIds.has(localId)) throw businessError(400, '连接标识不能重复')
      localIds.add(localId)
      const name = String(value.name ?? '').trim()
      if (name.length === 0 || name.length > 255) throw businessError(400, '连接名称不合法')
      const timeout = Number(value.timeoutMillis)
      const interval = Number(value.intervalMillis)
      if (!Number.isFinite(timeout) || timeout < 500 || timeout > 60_000) {
        throw businessError(400, `连接超时超出范围：${name}`)
      }
      if (!Number.isFinite(interval) || interval < 1_000 || interval > 86_400_000) {
        throw businessError(400, `连接轮询间隔超出范围：${name}`)
      }

      const supplied = cleanId(value.id)
      const existing = supplied !== null && !supplied.startsWith('draft:')
        ? await this.nodeOfKind(manager, supplied, 'CONNECTION', tenantId)
        : null
      const nodeId = existing ?? await createNode(manager, 'CONNECTION', owner, tenantId)
      await upsertRow(manager, CONNECTION, nodeId, {
        name,
        driverId: String(value.driverId ?? ''),
        protocolCode: String(value.protocolCode ?? ''),
        connectionString: String(value.connectionString ?? ''),
        timeoutMillis: Math.trunc(timeout),
        intervalMillis: Math.trunc(interval),
        enabled: value.enabled === true,
      })
      result.set(localId, nodeId)
      nodeIds.push(nodeId)
    }

    await this.deleteEdges(manager, { from: owner, relation: USES_CONNECTION_EDGE })
    for (const nodeId of nodeIds) await insertEdge(manager, owner, nodeId, USES_CONNECTION_EDGE)
    return result
  }

  private async nodeOfKind(
    manager: EntityManager,
    id: string,
    kind: string,
    tenantId: number | null,
  ): Promise<string | null> {
    const row = await repoOf(manager, NODE)
      .createQueryBuilder('n')
      .select([])
      .addSelect('CAST(n.id AS TEXT)', 'id')
      .where('CAST(n.id AS TEXT) = :id', { id })
      .andWhere('n.kind = :kind', { kind })
      .andWhere('n.archived = :notArchived', { notArchived: false })
      .andWhere('(n.tenantId IS NULL OR n.tenantId = :tenantId)', { tenantId })
      .getRawOne<Row>()
    return row === undefined ? null : String(row.id)
  }

  // -------------------------------------------------------------- interactions

  /**
   * Kotlin `AssemblyDatabase.saveInteractions()`。交互身份由「owner + kind + identifier」
   * 决定；identifier 是去掉组件前缀后的原始键，前缀只体现在图的 from 边上。
   */
  private async saveInteractions(
    manager: EntityManager,
    owner: string,
    componentNodes: readonly string[],
    components: readonly ResolvedComponent[],
    input: AssemblyConfiguration,
    connectionIds: ReadonlyMap<string, string>,
    tenantId: number | null,
  ): Promise<void> {
    const owners = [owner, ...componentNodes]
    const previousRows = await repoOf(manager, RELATION)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(r.toNodeId AS TEXT)', 'id')
      .addSelect('CAST(r.fromNodeId AS TEXT)', 'owner_node_id')
      .addSelect('i.kind', 'kind')
      .addSelect('i.identifier', 'identifier')
      .innerJoin(INTERACTION, 'i', 'i.id = r.toNodeId')
      .where('CAST(r.fromNodeId AS TEXT) IN (:...owners)', {
        owners: owners.map((item) => bindId(item) ?? item),
      })
      .andWhere('r.relation IN (:...kinds)', { kinds: [...INTERACTION_KINDS] })
      .getRawMany<Row>()
    const prior: PriorInteraction[] = previousRows.map((row) => ({
      id: String(row.id),
      ownerNodeId: String(row.owner_node_id),
      kind: String(row.kind),
      identifier: String(row.identifier),
    }))
    const bindingRows = await repoOf(manager, RELATION)
      .createQueryBuilder('r')
      .select([])
      .addSelect('CAST(r.fromNodeId AS TEXT)', 'binding_id')
      .addSelect('CAST(r.toNodeId AS TEXT)', 'interaction_id')
      .where('r.relation = :relation', { relation: INTERACTION_EDGE })
      .andWhere('CAST(r.toNodeId AS TEXT) IN (:...ids)', {
        ids: prior.length === 0 ? ['0'] : prior.map((item) => item.id),
      })
      .getRawMany<Row>()
    const oldBindings = new Map(bindingRows.map((row) => [String(row.interaction_id), String(row.binding_id)]))

    // 先清掉本装配所有交互边（绑定边不受影响），再按下述身份逐条重建。
    for (const node of owners) {
      await this.deleteEdges(manager, { from: node, kinds: [...INTERACTION_KINDS] })
    }

    const desired = this.desiredInteractions(owner, componentNodes, components, input, connectionIds)
    const retained = new Set<string>()
    const usedBindings = new Set<string>()

    for (const item of desired) {
      const supplied = cleanId(item.suppliedId)
      const previous = supplied !== null && prior.some((row) => row.id === supplied && row.kind === 'PROPERTY')
        ? supplied
        : prior.find((row) => row.ownerNodeId === item.ownerNodeId
          && row.kind === item.kind && row.identifier === item.identifier)?.id
      const interactionId = previous ?? await createNode(manager, item.kind, owner, tenantId)
      await repoOf(manager, NODE)
        .createQueryBuilder()
        .update()
        .set({ archived: false })
        .where('CAST(id AS TEXT) = :id', { id: interactionId })
        .execute()
      await upsertRow(manager, INTERACTION, interactionId, {
        identifier: item.identifier,
        kind: item.kind,
      })
      await insertEdge(manager, item.ownerNodeId, interactionId, item.kind, { slot: item.identifier })
      retained.add(interactionId)

      // `desiredInteractions` 已把局部 id 解析成图节点 id，这里不能再查一次映射。
      const target = cleanId(item.connectionId)
      const bindingId = oldBindings.get(interactionId) ?? await createNode(manager, 'BINDING', owner, tenantId)
      await upsertRow(manager, BINDING, bindingId, {
        readAddress: nullText(item.readAddress),
        writeAddress: nullText(item.writeAddress),
        scale: item.scale,
        offsetValue: item.offset,
        quadratic: item.quadratic,
        configuration: JSON.stringify(item.binding),
      })
      await this.singleLink(manager, bindingId, target, CONNECTION_EDGE)
      // 复用的 binding 还留着上一次的 INTERACTION 边；图边有唯一约束，先清再插。
      await this.deleteEdges(manager, { from: bindingId, relation: INTERACTION_EDGE })
      await insertEdge(manager, bindingId, interactionId, INTERACTION_EDGE)
      usedBindings.add(bindingId)
    }

    for (const row of prior) {
      if (retained.has(row.id)) continue
      await this.archiveNode(manager, row.id)
      await repoOf(manager, LATEST)
        .createQueryBuilder()
        .delete()
        .where('CAST(property_id AS TEXT) = :id', { id: row.id })
        .execute()
    }
    for (const [interactionId, bindingId] of oldBindings) {
      if (retained.has(interactionId) && usedBindings.has(bindingId)) continue
      await this.deleteEdges(manager, { to: bindingId, relation: INTERACTION_EDGE })
    }
  }

  /** 把前端提交的三个配置数组映射成「owner + 原始 key + kind」的交互。 */
  private desiredInteractions(
    owner: string,
    componentNodes: readonly string[],
    components: readonly ResolvedComponent[],
    input: AssemblyConfiguration,
    connectionIds: ReadonlyMap<string, string>,
  ): readonly DesiredInteraction[] {
    const prefixes = components
      .map((component, index) => ({
        nodeId: componentNodes[index]!,
        prefix: `${component.key}.${component.instanceKey}.`,
      }))
      .sort((a, b) => b.prefix.length - a.prefix.length)
    const locate = (key: string): { nodeId: string; identifier: string } => {
      const found = prefixes.find((item) => key.startsWith(item.prefix))
      return found === undefined
        ? { nodeId: owner, identifier: key }
        : { nodeId: found.nodeId, identifier: key.slice(found.prefix.length) }
    }
    const targetOf = (connectionId: string | null | undefined, field: string): string | null => {
      const local = cleanId(connectionId)
      if (local === null) return null
      const target = connectionIds.get(local)
      if (target === undefined) throw businessError(400, `${field}引用的连接不在当前装配中`)
      return target
    }
    const result: DesiredInteraction[] = []
    for (const property of input.properties ?? []) {
      const located = locate(String(property.key ?? ''))
      const target = targetOf(property.connectionId, `属性 ${property.key}`)
      result.push({
        ownerNodeId: located.nodeId,
        identifier: located.identifier,
        kind: 'PROPERTY',
        key: String(property.key ?? ''),
        // `suppliedId` 可选：`property.id` 是 `string | undefined`，直接赋值会
        // 在 exactOptionalPropertyTypes 下报 TS2379，所以只在有值时给键。
        ...(property.id === undefined ? {} : { suppliedId: property.id }),
        connectionId: target,
        binding: {
          pointType: String(property.pointType ?? 'NUMERIC'),
          ...(property.parameters === undefined || property.parameters === null ? {} : { parameters: property.parameters }),
          ...(property.historyPrecision === undefined || property.historyPrecision === null
            ? {}
            : { historyPrecision: Number(property.historyPrecision) }),
        },
        readAddress: nullText(property.readAddress),
        writeAddress: nullText(property.writeAddress),
        scale: numberOr(property.scale, 1),
        offset: numberOr(property.offset, 0),
        quadratic: numberOr(property.quadratic, 0),
      })
    }
    for (const action of input.actions ?? []) {
      const located = locate(String(action.key ?? ''))
      result.push({
        ownerNodeId: located.nodeId,
        identifier: located.identifier,
        kind: 'ACTION',
        key: String(action.key ?? ''),
        connectionId: targetOf(action.connectionId, `动作 ${action.key}`),
        binding: { ...action, connectionId: null },
        scale: 1,
        offset: 0,
        quadratic: 0,
      })
    }
    for (const event of input.events ?? []) {
      const located = locate(String(event.key ?? ''))
      result.push({
        ownerNodeId: located.nodeId,
        identifier: located.identifier,
        kind: 'EVENT',
        key: String(event.key ?? ''),
        connectionId: targetOf(event.connectionId, `事件 ${event.key}`),
        binding: { ...event, connectionId: null },
        scale: 1,
        offset: 0,
        quadratic: 0,
      })
    }
    return result
  }

  // ------------------------------------------------------------------ graph

  /** Kotlin `singleLink()`：先删 from+relation 下的全部边，再按需插一条。 */
  private async singleLink(
    manager: EntityManager,
    from: string,
    to: string | null,
    relation: string,
  ): Promise<void> {
    await this.deleteEdges(manager, { from, relation })
    if (to !== null) await insertEdge(manager, from, to, relation)
  }

  private async deleteEdges(
    manager: EntityManager,
    filter: { readonly from?: string; readonly to?: string; readonly relation?: string; readonly kinds?: readonly string[] },
  ): Promise<void> {
    // DELETE 在 PG 上不支持别名列引用（`missing FROM-clause entry for table "r"`）；
    // 与 asset-write 的删边口径一致：无别名 + 物理列名，两种方言同形。
    const qb = repoOf(manager, RELATION).createQueryBuilder().delete()
    if (filter.from !== undefined) {
      qb.where('CAST(from_node_id AS TEXT) = :from', { from: bindId(filter.from) ?? filter.from })
    } else if (filter.to !== undefined) {
      qb.where('CAST(to_node_id AS TEXT) = :to', { to: bindId(filter.to) ?? filter.to })
    } else {
      throw businessError(500, '删除边必须指定 from 或 to')
    }
    if (filter.relation !== undefined) qb.andWhere('relation = :relation', { relation: filter.relation })
    if (filter.kinds !== undefined) qb.andWhere('relation IN (:...kinds)', { kinds: [...filter.kinds] })
    await qb.execute()
  }

  private async archiveNode(manager: EntityManager, id: string): Promise<void> {
    await repoOf(manager, NODE)
      .createQueryBuilder()
      .update()
      .set({ archived: true })
      .where('CAST(id AS TEXT) = :id', { id })
      .execute()
  }
}

// -------------------------------------------------------------------- 工具

/** 新建图节点，继承 owner 的租户（Kotlin `AssemblyDatabase.node()`）。 */
async function createNode(
  manager: EntityManager,
  kind: string,
  owner: string | null,
  fallbackTenantId: number | null,
): Promise<string> {
  let tenantId = fallbackTenantId
  if (owner !== null) {
    const row = await repoOf(manager, NODE)
      .createQueryBuilder('n')
      .select([])
      .addSelect('n.tenantId', 'tenant_id')
      .where('CAST(n.id AS TEXT) = :id', { id: bindId(owner) ?? owner })
      .getRawOne<Row>()
    tenantId = row === undefined ? fallbackTenantId : numberOr(row.tenant_id, fallbackTenantId ?? 0)
  }
  const id = legacyIdGenerator.next()
  const bound = bindId(id) ?? String(id)
  await repoOf(manager, NODE).insert({
    id: bound,
    kind,
    sourceType: null,
    sourceId: null,
    tenantId,
    archived: false,
    createTime: currentTimestamp(),
  })
  return bound
}

async function insertEdge(
  manager: EntityManager,
  from: string,
  to: string,
  relation: string,
  options: { readonly slot?: string; readonly sort?: number } = {},
): Promise<void> {
  const id = legacyIdGenerator.next()
  await repoOf(manager, RELATION).insert({
    id: bindId(id) ?? String(id),
    fromNodeId: bindId(from) ?? from,
    toNodeId: bindId(to) ?? to,
    relation,
    graphId: null,
    graphVersion: 1,
    slot: options.slot ?? '',
    sort: options.sort ?? 0,
    createTime: currentTimestamp(),
  })
}

/** 同一 id 的行存在则更新、否则插入；在事务里逐条执行，避免方言相关的 upsert SQL。 */
async function upsertRow(
  manager: EntityManager,
  entity: string,
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  const bound = bindId(id) ?? id
  const found = await repoOf(manager, entity)
    .createQueryBuilder('e')
    .select([])
    .addSelect('e.id', 'id')
    .where('CAST(e.id AS TEXT) = :id', { id: bound })
    .getRawOne<Row>()
  if (found === undefined) {
    await repoOf(manager, entity).insert({ id: bound, ...values })
  } else {
    await repoOf(manager, entity)
      .createQueryBuilder()
      .update()
      .set(values)
      .where('CAST(id AS TEXT) = :id', { id: bound })
      .execute()
  }
}

function nextInstanceKey(key: string, used: ReadonlySet<string>): string {
  let index = 1
  while (used.has(`${key}.instance${index}`)) index++
  return `instance${index}`
}

function cleanId(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  return value
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function nullText(value: string | null | undefined): string | null {
  return value === null || value === undefined || value === '' ? null : value
}

function numberOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined) return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function parseJson<T>(value: unknown): T | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text.length === 0 || text === '{}' || text === 'null') return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}
