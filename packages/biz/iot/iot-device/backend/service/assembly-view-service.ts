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
 *   加 `INTERACTION` 边（交互实例 → 绑定），绑定的现场连接是 `CONNECTION` 边。
 *
 * ## 为什么全是「先取主行、再按去重外键查一次」
 *
 * 原实现是五条 JOIN 语句（`instance ⋈ node ⋈ COMPONENT ⋈ MODEL ⋈ COMPONENT_CONNECTION`
 * 之类）。谓词读端口 `db.queries()` 按**一个模型**声明投影，没有 join 入口
 * （理由见 `tgm-ext/backend/query.ts` 文件头），所以每条 JOIN 都拆成「取主行 →
 * 收集外键 → `oneOf` 再查一次」，JOIN 的语义逐条搬进 JS：
 *
 * | 原 SQL | 现在的表达 |
 * | --- | --- |
 * | `innerJoin X` | 第二段查不到 → 该行不出现（`continue` / `filter`） |
 * | `leftJoin X` | 第二段查不到 → 该字段缺席（`undefined` → 键不出现在响应里） |
 * | `ORDER BY a, b` | 主行由数据库按 `b` 排好，再用稳定排序按 `a` 排（见 ⑤⑥） |
 * | `CASE … \|\| …` 拼 `full_key` | 在 JS 里拼前缀（见 ⑦） |
 *
 * 拆开后最大的收益是**判据只有一份**：租户与归档走 `graph-visibility.ts` 的两个
 * 谓词，编号列的 `cast(… as text)` 由描述符给，调用点既没有列名也没有 `?` 占位符。
 *
 * `/assembly/models` 与 `/assembly/capabilities` 由 Controller 直接复用
 * `ComponentCatalogService.models()` 与 `allDrivers()` —— 它们与 Kotlin 的
 * `ModelDocumentStore.list()` / `DeviceClient.protocols()` 同源。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  textOf,
  type Db,
  type QueryOptions,
} from '@zjarlin/tgm-ext/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { parseJsonPreservingUnsafeIntegers } from '../../shared/json-token.ts'
import type {
  AssemblyProtocolConfiguration,
  AssemblyStateRow,
  ComponentInstanceRow,
  ConnectionRow,
  InteractionBindingRow,
  InteractionRow,
  ModelDocumentRow,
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
} from '../../shared/assembly.ts'
import { assemblyOwnerAssetId } from '../assembly-id.ts'
import { nodeNotArchived, nodeVisible, type TenantIdLike } from './graph-visibility.ts'

/**
 * 读侧要的连接面。
 *
 * 只有谓词读端口 `queries()`：这个服务**只读**，把写端口与 `transaction` 放进
 * 签名就等于承诺「这里也会写库」，而装配视图从来不改任何一行。
 */
export interface AssemblyDbConnection extends Pick<Db, 'queries'> {}

const NODE = 'IotNode'
const RELATION = 'BaseNodeRelation'
const INSTANCE = 'IotComponentInstance'
const STATE = 'IotAssemblyState'
const CONNECTION = 'IotConnection'
const INTERACTION = 'IotInteractionInstance'
const BINDING = 'IotInteractionBinding'
const MODEL = 'IotModelDocument'

const MODEL_EDGE = 'MODEL'
const PRODUCT_EDGE = 'PRODUCT'
const COMPONENT_EDGE = 'COMPONENT'
const COMPONENT_CONNECTION_EDGE = 'COMPONENT_CONNECTION'
const USES_CONNECTION_EDGE = 'USES_CONNECTION'
const CONNECTION_EDGE = 'CONNECTION'
const INTERACTION_EDGE = 'INTERACTION'

/** `iot_connection` 的投影：`connectionViewOf()` 一次要用到的全部列。 */
const CONNECTION_PROPERTIES = [
  'id', 'name', 'driverId', 'protocolCode', 'connectionString',
  'timeoutMillis', 'intervalMillis', 'enabled',
] as const

/** 连接下拉的条数上限（Kotlin `AssemblyReader.connections()` 的 `limit 1000`）。 */
const MAX_LIST_LIMIT = 1000

const DEFAULT_POINT_TYPE = 'NUMERIC'
const INTERACTION_KINDS = ['PROPERTY', 'ACTION', 'EVENT']

/** 一条「from → to」的边；几乎所有拆段都用这一个形状。 */
interface EdgeRow {
  readonly fromNodeId: unknown
  readonly toNodeId: unknown
  readonly relation?: unknown
}

/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const ASSEMBLY_VIEW_SERVICE: ServiceToken<AssemblyViewService> =
  Symbol.for('zjarlin.iot-device.assembly-view') as ServiceToken<AssemblyViewService>

@Single(ASSEMBLY_VIEW_SERVICE)
export class AssemblyViewService {
  private readonly db: AssemblyDbConnection

  /** 连接由容器给（`GRM_DB`），收窄成谓词读端口一项。 */
  constructor(@inject(GRM_DB) connection: Db) {
    this.db = connection
  }

  /**
   * `GET /iot/{kind}/assembly?id=`。`kind` 决定资产表，`tenantId` 来自请求上下文。
   * 资产不属于当前租户时抛 403（Kotlin `AuthorizationException` / `ValidationException`）。
   */
  async view(kind: 'device' | 'product', id: string, tenantId: TenantIdLike): Promise<AssemblyView> {
    const nodeId = await this.ownerNodeId(kind, id, tenantId)
    const nodeParam = bindId(nodeId) ?? nodeId

    // ③ 装配状态（可能没有 —— 那就是一个全新装配）。
    const stateRows = await this.rowsOf<AssemblyStateRow>(STATE, [
      'revision', 'enabled', 'protocolConfiguration', 'connectionId', 'privateModel',
    ], { filters: [{ kind: 'equals', property: 'ownerId', value: nodeParam }] })
    const state = stateRows[0]
    const revision = textOrNull(state?.revision) ?? '0'

    // ④ 本体 MODEL / PRODUCT 边。
    const targetRows = await this.rowsOf<TargetRow>(RELATION, ['toNodeId', 'relation'], {
      filters: [
        { kind: 'equals', property: 'fromNodeId', value: nodeParam },
        { kind: 'oneOf', property: 'relation', value: [MODEL_EDGE, PRODUCT_EDGE] },
      ],
    })
    const modelTarget = targetRows.find((row) => row.relation === MODEL_EDGE)
    const productTarget = targetRows.find((row) => row.relation === PRODUCT_EDGE)
    const modelId = nullText(modelTarget?.toNodeId)
    const productId = productTarget === undefined
      ? undefined
      : await this.sourceIdOfNode(String(productTarget.toNodeId))

    // ⑤ 组件实例 + 它指向的模型 / 现场连接。
    //
    // 原实现是一条 `instance inner join node inner join COMPONENT 边 inner join MODEL 边
    // left join COMPONENT_CONNECTION 边` 的语句。拆成四段：COMPONENT 边（决定归属与
    // 排序）→ 实例行 → 图节点可见性 → MODEL / COMPONENT_CONNECTION 边。
    const componentEdges = await this.rowsOf<{ readonly toNodeId: unknown; readonly sort: unknown }>(
      RELATION,
      ['toNodeId', 'sort'],
      {
        filters: [
          { kind: 'equals', property: 'fromNodeId', value: nodeParam },
          { kind: 'equals', property: 'relation', value: COMPONENT_EDGE },
        ],
        orders: [{ property: 'sort', direction: 'asc' }],
      },
    )
    const componentIds = [...new Set(componentEdges.map((row) => String(row.toNodeId)))]
    const componentRows = componentIds.length === 0
      ? []
      : await this.rowsOf<ComponentInstanceRow>(INSTANCE, [
        'id', 'catalogId', 'componentKey', 'instanceKey', 'title', 'protocolConfiguration',
      ], {
        filters: [{ kind: 'oneOf', property: 'id', value: componentIds }],
        // 原 SQL 的 `addOrderBy(c.componentKey, c.instanceKey)`：交给数据库排，
        // 同 `sort` 的并列项按数据库的排序规则（而不是 JS 的码元序）定序。
        orders: [
          { property: 'componentKey', direction: 'asc' },
          { property: 'instanceKey', direction: 'asc' },
        ],
      })
    const byId = new Map(componentRows.map((row) => [String(row.id), row]))
    // `innerJoin iot_node cn` 的语义：实例节点被归档就不出现（租户由 owner 入口校验）。
    const unarchivedComponents = await this.unarchivedNodeIds(componentRows.map((row) => String(row.id)))
    // MODEL / COMPONENT_CONNECTION 边一条语句取回，再按 `relation` 分成两张表：
    // 原 SQL 里 MODEL 是 `innerJoin`（没有边就整行消失）、COMPONENT_CONNECTION 是
    // `leftJoin`（没有边只让 `connectionId` 缺席），两者的差别只在调用点怎么读。
    const liveComponentIds = [...unarchivedComponents]
    const componentEdgesOf = liveComponentIds.length === 0
      ? []
      : await this.rowsOf<EdgeRow>(RELATION, ['fromNodeId', 'toNodeId', 'relation'], {
        filters: [
          { kind: 'oneOf', property: 'fromNodeId', value: liveComponentIds },
          { kind: 'oneOf', property: 'relation', value: [MODEL_EDGE, COMPONENT_CONNECTION_EDGE] },
        ],
      })
    const modelOfComponent = edgeTargetMap(componentEdgesOf, MODEL_EDGE)
    const connectionOfComponent = edgeTargetMap(componentEdgesOf, COMPONENT_CONNECTION_EDGE)
    const componentSort = new Map(componentEdges.map((edge) => [String(edge.toNodeId), numberOr(edge.sort, 0)]))
    // 顺序 = 原 SQL 的 `ORDER BY o.sort, c.componentKey, c.instanceKey`：
    // `componentRows` 已由数据库按 key/instanceKey 排好，再按边上的 `sort` 做一次
    // **稳定**排序（ECMAScript 规范保证 `Array#sort` 稳定），两级键于是合成一次。
    const orderedComponents = [...componentEdges]
      .map((edge) => String(edge.toNodeId))
      .map((id) => byId.get(id))
      .filter((row): row is ComponentInstanceRow => row !== undefined)
      // `innerJoin RELATION m`：没有 MODEL 边的实例整行消失。
      .filter((row) => modelOfComponent.has(String(row.id)))
      .sort((left, right) => (componentSort.get(String(left.id)) ?? 0) - (componentSort.get(String(right.id)) ?? 0))
    const components: ComponentInstance[] = orderedComponents.map((row) => {
      const componentId = String(row.id)
      const connectionId = nullText(connectionOfComponent.get(componentId))
      const protocol = asProtocol(parseJson<AssemblyProtocolConfiguration>(row.protocolConfiguration))
      return {
        // `id` 是可选的（`string | undefined`）：库里读出来是 `string | null`，
        // 换成「键缺席」而不是 `id: null`，否则与 `ComponentInstance.id?: string`
        // 不相容（exactOptionalPropertyTypes）。
        ...(textOrNull(row.id) === null ? {} : { id: componentId }),
        catalogId: nullText(row.catalogId),
        key: String(row.componentKey ?? ''),
        instanceKey: String(row.instanceKey ?? ''),
        title: String(row.title ?? ''),
        modelId: String(modelOfComponent.get(componentId) ?? ''),
        ...(connectionId === null ? {} : { connectionId }),
        ...(protocol === null ? {} : { protocol }),
      }
    })

    // ⑥ 本体使用的现场连接（USES_CONNECTION 边）：先按边取目标与排序，再取连接行。
    const useEdges = await this.rowsOf<{ readonly toNodeId: unknown; readonly sort: unknown }>(
      RELATION,
      ['toNodeId', 'sort'],
      {
        filters: [
          { kind: 'equals', property: 'fromNodeId', value: nodeParam },
          { kind: 'equals', property: 'relation', value: USES_CONNECTION_EDGE },
        ],
        orders: [{ property: 'sort', direction: 'asc' }],
      },
    )
    const useIds = [...new Set(useEdges.map((edge) => String(edge.toNodeId)))]
    const connectionRows = useIds.length === 0
      ? []
      : await this.rowsOf<ConnectionRow>(CONNECTION, CONNECTION_PROPERTIES, {
        filters: [{ kind: 'oneOf', property: 'id', value: useIds }],
        orders: [{ property: 'name', direction: 'asc' }],
      })
    const connectionById = new Map(connectionRows.map((row) => [String(row.id), row]))
    const useSort = new Map(useEdges.map((edge) => [String(edge.toNodeId), numberOr(edge.sort, 0)]))
    // 同 ⑤：连接行已由数据库按 `name` 排好，再按边上的 `sort` 稳定排序 ——
    // 合起来就是原 SQL 的 `ORDER BY o.sort, c.name`。
    const orderedConnections = useIds
      .map((id) => connectionById.get(id))
      .filter((row): row is ConnectionRow => row !== undefined)
      .sort((left, right) => (useSort.get(String(left.id)) ?? 0) - (useSort.get(String(right.id)) ?? 0))
    const connections: ConnectionConfiguration[] = orderedConnections.map(connectionViewOf)

    // ⑦ 交互实例：本体（前缀空）+ 每个组件（前缀 `key.instanceKey.`）。
    //
    // 原实现是一条 `RELATION r inner join INTERACTION i inner join NODE n left join INSTANCE c`
    // 的语句，`full_key` 由 SQL 的 `CASE` + `||` 拼出来。端口既没有 join 也没有字符串
    // 拼接，所以拆成四段、把前缀挪到 JS（顺序就是下面 ①②③④）。
    //
    // 参与判定的 owner 只有「本体 + 通过 ⑤ 的组件实例」：原 SQL 的 `IN (...componentIds)`
    // 里就是那批 id，被归档或没有 MODEL 边的实例连边都不算。
    const owners = [nodeParam, ...orderedComponents.map((row) => String(row.id))]
    const interactionEdges = await this.rowsOf<EdgeRow>(RELATION, ['fromNodeId', 'toNodeId'], {
      filters: [
        { kind: 'oneOf', property: 'fromNodeId', value: owners },
        { kind: 'oneOf', property: 'relation', value: [...INTERACTION_KINDS] },
      ],
    })
    // ① 交互实例 id → 它的 owner 节点 id（每个实例最多一条这类边，见
    //    `uk_iot_owned_instance`；取第一条即可）。
    const ownerOfInteraction = new Map<string, string>()
    for (const edge of interactionEdges) {
      const id = String(edge.toNodeId)
      if (!ownerOfInteraction.has(id)) ownerOfInteraction.set(id, String(edge.fromNodeId))
    }
    // ② `innerJoin INTERACTION i on i.id = r.toNodeId`，并按 `kind, identifier` 排序
    //    （原 SQL 的 `ORDER BY i.kind, i.identifier`，交给数据库定序）。
    const interactionInstances = ownerOfInteraction.size === 0
      ? []
      : await this.rowsOf<InteractionRow>(INTERACTION, ['id', 'kind', 'identifier'], {
        filters: [{ kind: 'oneOf', property: 'id', value: [...ownerOfInteraction.keys()] }],
        orders: [
          { property: 'kind', direction: 'asc' },
          { property: 'identifier', direction: 'asc' },
        ],
      })
    // ③ `innerJoin NODE n on n.id = i.id and n.archived = false` —— **不带租户**：
    //    交互实例自己没有租户列，归属由 owner 决定，owner 已在入口校验过。
    const liveInteractions = await this.unarchivedNodeIds(interactionInstances.map((row) => String(row.id)))
    const interactionRows = interactionInstances.filter((row) => liveInteractions.has(String(row.id)))
    // ④ 拼 full key。本体自己不加前缀；组件实例是 `组件键.实例键.`。
    //    原 SQL 用 `COALESCE(c.componentKey,'') || '.' || COALESCE(c.instanceKey,'') || '.'`
    //    兜住「边指向的实例行不存在」这一格（这时前缀是 `..`），这里用同样的空串折叠。
    const keyOfInteraction = new Map<string, string>()
    for (const row of interactionRows) {
      const id = String(row.id)
      const owner = byId.get(ownerOfInteraction.get(id) ?? '')
      const prefix = owner === undefined
        ? ''
        : `${String(owner.componentKey ?? '')}.${String(owner.instanceKey ?? '')}.`
      keyOfInteraction.set(id, `${prefix}${String(row.identifier ?? '')}`)
    }

    // ⑧ 点位绑定（含现场连接边）：INTERACTION 边（绑定 → 交互实例）→ 绑定行 → CONNECTION 边。
    const liveInteractionIds = interactionRows.map((row) => String(row.id))
    const bindings = new Map<string, { readonly row: InteractionBindingRow; readonly connectionId: string | null }>()
    if (liveInteractionIds.length > 0) {
      // `where("r.relation = 'INTERACTION'")`：绑定的边方向与交互边相反，
      // from 是绑定节点、to 是交互实例。
      const bindingEdges = await this.rowsOf<EdgeRow>(RELATION, ['fromNodeId', 'toNodeId'], {
        filters: [
          { kind: 'equals', property: 'relation', value: INTERACTION_EDGE },
          { kind: 'oneOf', property: 'toNodeId', value: liveInteractionIds },
        ],
      })
      const bindingOfInteraction = new Map<string, string>()
      for (const edge of bindingEdges) {
        const id = String(edge.toNodeId)
        if (!bindingOfInteraction.has(id)) bindingOfInteraction.set(id, String(edge.fromNodeId))
      }
      const bindingIds = [...new Set(bindingOfInteraction.values())]
      const bindingRows = bindingIds.length === 0
        ? []
        : await this.rowsOf<InteractionBindingRow>(BINDING, [
          'id', 'readAddress', 'writeAddress', 'scale', 'offsetValue', 'quadratic',
        ], {
          filters: [{ kind: 'oneOf', property: 'id', value: bindingIds }],
          // `configuration` 在 PG 上是 `jsonb`（驱动直接交对象、sql.js 上是 TEXT），
          // 用计算列在 SQL 侧 cast 成文本，两条方言给出同一份原文 —— 否则
          // `String(object)` 是 `"[object Object]"`。
          computed: { configuration: textOf('configuration').fn },
        })
      const bindingById = new Map(bindingRows.map((row) => [String(row.id), row]))
      const connectionEdges = bindingIds.length === 0
        ? []
        : await this.rowsOf<EdgeRow>(RELATION, ['fromNodeId', 'toNodeId'], {
          filters: [
            { kind: 'equals', property: 'relation', value: CONNECTION_EDGE },
            { kind: 'oneOf', property: 'fromNodeId', value: bindingIds },
          ],
        })
      const connectionOfBinding = new Map<string, string>()
      for (const edge of connectionEdges) {
        const from = String(edge.fromNodeId)
        if (!connectionOfBinding.has(from)) connectionOfBinding.set(from, String(edge.toNodeId))
      }
      for (const [interactionId, bindingId] of bindingOfInteraction) {
        const row = bindingById.get(bindingId)
        // `innerJoin BINDING b`：绑定行不存在就不算（Kotlin 侧同一条 inner join）。
        if (row === undefined) continue
        bindings.set(interactionId, { row, connectionId: nullText(connectionOfBinding.get(bindingId)) })
      }
    }

    const properties: PropertyConfiguration[] = []
    const actions: ActionBinding[] = []
    const events: EventBinding[] = []
    for (const interaction of interactionRows) {
      const interactionId = String(interaction.id)
      const binding = bindings.get(interactionId)
      if (binding === undefined) continue
      const key = keyOfInteraction.get(interactionId) ?? String(interaction.identifier ?? '')
      const connectionId = binding.connectionId
      if (interaction.kind === 'PROPERTY') {
        // Kotlin 对缺少 CONNECTION 边的绑定直接 requireNotNull 抛错；这里跳过脏行，
        // 避免一条坏数据让整张装配页打不开。
        if (connectionId === null) continue
        const point = parseJson<PointConfiguration>(binding.row.configuration)
        const readAddress = nullText(binding.row.readAddress)
        const writeAddress = nullText(binding.row.writeAddress)
        properties.push({
          id: interactionId,
          key,
          connectionId,
          ...(readAddress === null ? {} : { readAddress }),
          ...(writeAddress === null ? {} : { writeAddress }),
          scale: numberOr(binding.row.scale, 1),
          offset: numberOr(binding.row.offsetValue, 0),
          quadratic: numberOr(binding.row.quadratic, 0),
          pointType: point?.pointType || DEFAULT_POINT_TYPE,
          parameters: point?.parameters ?? {},
          historyPrecision: point?.historyPrecision ?? null,
        })
      } else if (interaction.kind === 'ACTION') {
        const parsed = parseJson<Partial<ActionBinding>>(binding.row.configuration)
        actions.push({
          ...(parsed ?? {}),
          key,
          ...(connectionId === null ? {} : { connectionId }),
          argumentKeys: Array.isArray(parsed?.argumentKeys) ? parsed.argumentKeys : [],
          steps: Array.isArray(parsed?.steps) ? parsed.steps : [],
        } as ActionBinding)
      } else if (interaction.kind === 'EVENT') {
        const parsed = parseEventBinding(binding.row.configuration)
        events.push({
          ...(parsed ?? {}),
          key,
          ...(connectionId === null ? {} : { connectionId }),
          intervalMillis: numberOr(parsed?.intervalMillis, 1000),
        } as EventBinding)
      }
    }

    // ⑨ 文档：本体 + 各组件引用的模型（去重、租户可见、未归档）。
    //
    // 原实现是 `iot_model_document inner join iot_node`。拆两段：先取文档行，
    // 再按这批 id 取可见节点 —— 文档行比节点少得多，方向与 `availableConnections()`
    // 同一条理由；而且 `archived` / `tenant_id` 只存在于 `iot_node` 上，
    // `nodeVisible()` 的谓词只能挂在 `IotNode` 的查询上。
    const modelIds = [...new Set([
      ...(modelId === null ? [] : [modelId]),
      ...orderedComponents.map((row) => nullText(modelOfComponent.get(String(row.id))))
        .filter((value): value is string => value !== null),
    ])]
    const modelRows = modelIds.length === 0 ? [] : await this.rowsOf<ModelDocumentRow>(
      MODEL,
      ['id', 'modelKey', 'version', 'title'],
      {
        filters: [{ kind: 'oneOf', property: 'id', value: modelIds }],
        // `document` 在 PG 上是 `jsonb`，同 ⑧ 的 `configuration`。
        computed: { document: textOf('document').fn },
      },
    )
    const visibleModels = await this.visibleNodeIds(modelRows.map((row) => String(row.id)), tenantId)
    const models: ModelDocument[] = modelRows
      .filter((row) => visibleModels.has(String(row.id)))
      .map((row) => ({
        id: String(row.id),
        key: String(row.modelKey ?? ''),
        version: numberOr(row.version, 1),
        title: String(row.title ?? ''),
        document: String(row.document ?? ''),
      }))

    const coreProtocol = asProtocol(parseJson<AssemblyProtocolConfiguration>(state?.protocolConfiguration))
    // 私有能力片段：列里存的是 JSON 原文；空串/坏 JSON 一律按「没有私有能力」处理
    //（与 `parseJson()` 对 `protocol` 的宽容一致 —— 一条坏行不该让整张装配页 500）。
    const privateModel = parseJson<Record<string, unknown>>(state?.privateModel)
    // 键集是契约的一部分：`modelId` / `productId` / `protocol` / `privateModel` 四个
    // **可空**字段在 Kotlin 侧是 `data class` 的 `val …: T? = null`，Jackson 序列化
    // **恒出键**、值为 `null`。早先这里写成「有值才出键」（`...(x === null ? {} : { x })`），
    // 于是「设备没有本体模型」这类最常见的情形反而少几个键 —— 形状对、键集错，单看
    // 一条响应看不出来。实测 `GET /iot/device/assembly?id=<无模型设备>`：
    // JVM `{modelId: null, productId: null, protocol: null}`，TS 这三个键全缺。
    const configuration: AssemblyConfiguration = {
      expectedRevision: revision,
      modelId: modelId ?? null,
      productId: productId ?? null,
      components,
      connections,
      properties,
      actions,
      events,
      enabled: boolOf(state?.enabled),
      protocol: coreProtocol,
      connectionId: nullText(state?.connectionId),
      privateModel: privateModel === null ? null : JSON.stringify(privateModel),
    }
    // 顶层键序照 `data class AssemblyView(nodeId, owner, revision, configuration,
    // models, interactions)` 的声明序：JSON 的对象键序对 `JSON.stringify` 之后逐字节
    // 比对是可见的，而 `nodeId` 在 `owner` 之前。
    return {
      nodeId,
      owner: { kind: kind === 'device' ? 'DEVICE' : 'PRODUCT', id },
      revision,
      configuration,
      models,
      interactions: interactionRows.map((row) => ({
        id: String(row.id),
        key: keyOfInteraction.get(String(row.id)) ?? String(row.identifier ?? ''),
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
   *
   * 方向选「连接 → 节点」而不是反过来：连接是每个装配手工建的业务对象（一台设备
   * 几条），而 `iot_node` 里装着设备、模型、组件、点位、交互实例……按节点集合去
   * `in (…)` 会先把整张图读出来。也正因为过滤要**先于**上限生效，这里不能把
   * `limit 1000` 交给 SQL，而是过滤之后再切（原 SQL 的 join 就在 limit 之前）。
   */
  async availableConnections(tenantId: TenantIdLike): Promise<readonly ConnectionConfiguration[]> {
    const rows = await this.rowsOf<ConnectionRow>(CONNECTION, CONNECTION_PROPERTIES, {
      orders: [{ property: 'name', direction: 'asc' }],
    })
    const visible = await this.visibleNodeIds(rows.map((row) => String(row.id)), tenantId)
    // Kotlin 的 `tenant_id IS NOT DISTINCT FROM ?`：租户为空时不过滤，NULL 行始终共享
    // —— 这条语义收在 `nodeVisible()` 里。
    return rows
      .filter((row) => visible.has(String(row.id)))
      .slice(0, MAX_LIST_LIMIT)
      .map(connectionViewOf)
  }

  /**
   * 资产 → 图节点，是所有装配子接口共用的入口校验（Kotlin `AssemblyDatabase.owner`）。
   * 抽成公共方法让运行时查询服务（latest/status/history-page/events/operations）
   * 走同一条租户与归档判定，避免各自实现出不同的口径。
   *
   * ## 两句话分两档，不是一句 403
   *
   * 修前这里两处都抛 `403 设备或产品不属于当前租户` —— 那句话来自
   * `AssemblyReader.requireOwner()`，只有 `thing/**` 那几条走它。`owner()` 自己的
   * 两条是 **400** 且各说一件事：
   *
   * | 判据 | JVM 文案 | 业务码 |
   * | --- | --- | --- |
   * | ① 资产表无此未删行 | `产品或设备不存在` | 400 |
   * | ② 资产在，图节点缺席/归档/租户不可见 | `资产尚未建立图身份或无权访问` | 400 |
   *
   * 合成一句的代价是前端分不清「选错了设备」与「这个设备的图还没建」：前者改选择，
   * 后者要去装配页保存一次。实测（`:48099`）两档在 `id=1`（无此行）、
   * `id=7777000000000000010`（有资产无图节点）、跨租户三种输入上各自成立。
   */
  async ownerNodeId(
    kind: 'device' | 'product',
    id: string,
    tenantId: TenantIdLike,
  ): Promise<string> {
    const sourceEntity = kind === 'device' ? 'IotDevice' : 'IotProduct'
    const sourceTable = kind === 'device' ? 'iot_device' : 'iot_product'
    // `id` 到这里还是**查询串原文**（或请求体里的 `productId` 原文），第一句就是
    // Kotlin `AssemblyDatabase.owner()` 的 `owner.id.toLongOrNull()`。放在这里而不是
    // 路由入口，是因为 JVM 把「不是合法 Long」这一档排到 `call.receive<T>()` **之后**
    // —— 详见 `assembly-parameters.ts` 的顺序表。
    const assetId = assemblyOwnerAssetId(id)

    // ① 资产存在且未删除（Kotlin `@LogicalDeleted` → `deleted = 0`）。
    const assets = await this.rowsOf<{ readonly id: unknown }>(sourceEntity, ['id'], {
      filters: [
        { kind: 'equals', property: 'id', value: assetId },
        { kind: 'equals', property: 'deleted', value: 0 },
      ],
    })
    if (assets.length === 0) throw businessError(400, '产品或设备不存在')

    // ② 找到图节点（Kotlin `AssemblyDatabase.owner`）。
    const nodes = await this.rowsOf<{ readonly id: unknown }>(NODE, ['id'], {
      filters: [
        { kind: 'equals', property: 'sourceType', value: sourceTable },
        { kind: 'equals', property: 'sourceId', value: assetId },
      ],
      where: nodeVisible(tenantId),
    })
    const value = nodes[0]?.id
    if (value === undefined || value === null) {
      throw businessError(400, '资产尚未建立图身份或无权访问')
    }
    return String(value)
  }

  // ------------------------------------------------------------------ 私有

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

  /**
   * 这批节点里**未归档**的那些 id（原 SQL 的 `innerJoin iot_node` 那一半）。
   *
   * 返回集合而不是行：调用点要的是「在不在图上」，行本身对它们没有意义。
   */
  private async unarchivedNodeIds(ids: readonly string[]): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set()
    const rows = await this.rowsOf<{ readonly id: unknown }>(NODE, ['id'], {
      filters: [{ kind: 'oneOf', property: 'id', value: ids }],
      where: nodeNotArchived(),
    })
    return new Set(rows.map((row) => String(row.id)))
  }

  /** 这批节点里**租户可见且未归档**的那些 id（`nodeVisible()` 的判据）。 */
  private async visibleNodeIds(ids: readonly string[], tenantId: TenantIdLike): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set()
    const rows = await this.rowsOf<{ readonly id: unknown }>(NODE, ['id'], {
      filters: [{ kind: 'oneOf', property: 'id', value: ids }],
      where: nodeVisible(tenantId),
    })
    return new Set(rows.map((row) => String(row.id)))
  }

  /** `iot_node.source_id`（PRODUCT 边指向的节点）→ 产品 id。 */
  private async sourceIdOfNode(id: string): Promise<string | undefined> {
    const rows = await this.rowsOf<{ readonly sourceId: unknown }>(NODE, ['sourceId'], {
      filters: [{ kind: 'equals', property: 'id', value: bindId(id) ?? id }],
    })
    return nullText(rows[0]?.sourceId) ?? undefined
  }
}

// -------------------------------------------------------------------- 工具

/**
 * 一类边 → 「from 节点 → to 节点」的映射。
 *
 * 同一 (from, relation) 上本应只有一条边（`uk_iot_single_target` / `uk_iot_component_slot`
 * 这类唯一索引在守），所以这里取**第一条**；真出现两条时行为与原 SQL 的
 * `leftJoin` 也一致 —— 后者会给出两行，调用点 `find()` 取的同样是第一条。
 */
function edgeTargetMap(edges: readonly EdgeRow[], relation: string): ReadonlyMap<string, string> {
  const targets = new Map<string, string>()
  for (const edge of edges) {
    if (edge.relation !== relation) continue
    const from = String(edge.fromNodeId)
    if (!targets.has(from)) targets.set(from, String(edge.toNodeId))
  }
  return targets
}

/** `ConnectionRow`（DB 原始行）→ 前端 `ConnectionConfiguration`。 */
function connectionViewOf(row: ConnectionRow): ConnectionConfiguration {
  const connectionId = nullText(row.id)
  return {
    ...(connectionId === null ? {} : { id: connectionId }),
    name: String(row.name ?? ''),
    driverId: String(row.driverId ?? ''),
    protocolCode: String(row.protocolCode ?? ''),
    connectionString: String(row.connectionString ?? ''),
    timeoutMillis: numberOr(row.timeoutMillis, 5000),
    intervalMillis: numberOr(row.intervalMillis, 5000),
    enabled: boolOf(row.enabled),
  }
}

/**
 * 库里的协议配置 → 契约里的 `ComponentProtocol`。
 *
 * 这里**保留**存量模板地址：组件库改造前把寄存器写在租户级定义里，读回它们才能
 * 在旧组件 / 迁移提示里说明「当时带了几条模板点位」。组件实例与本体协议保存时都会
 * 归一成「协议种类 + 空数组」，所以读到旧地址不会被复制进设备的现场点位。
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

/**
 * 事件绑定配置 → 对象，**只保留超出安全整数范围的整数原文**。
 *
 * 条件阈值可能是裸的 19 位整数（`9007199254740993`）。普通 `JSON.parse` 会把它
 * 舍成 `…992`，下一次保存又把这个舍过的值写回，几轮之后原文就永远没了。这里
 * 只对事件绑定用保真解析：事件配置里没有参与工程换算的数值，条件阈值在运行期
 * 由 `condition-events.ts` 的 `jsonTokenText()` 取出原文比较；动作步骤与点位参数
 * 仍走普通解析，浮点值保持 `number`，不会被标记影响写入换算。
 */
function parseEventBinding(value: unknown): Partial<EventBinding> | null {
  if (value === null || value === undefined) return null
  const text = typeof value === 'string' ? value.trim() : ''
  if (text.length === 0 || text === '{}' || text === 'null') return null
  try {
    const parsed: unknown = parseJsonPreservingUnsafeIntegers(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Partial<EventBinding>
      : null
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
