/**
 * 组件库（`/iot/component`）的读写服务。
 *
 * 逐字对齐 Kotlin `ComponentCatalog` / `ModelDocumentStore` 的语义：
 * - 租户隔离走 `iot_node.tenant_id`：`NULL`（共享）或 = 当前租户；
 * - 组件与模型的归档标记在 `iot_node.archived`，不在各自的表上；
 * - 组件→模型是 `base_node_relation(relation='MODEL')` 的一条单边（singleLink）；
 * - 模型 key 与组件 key 都由服务端派生，文档发布后不可变；
 * - 读走谓词读端口（`queries()` / `queriesIn()`），写走 `inserts*` / `updates*` /
 *   `deletes*`，语句里没有一个字面量列名、也没有一个手写占位符。
 *
 * ## 三段「端口表达不了、保留裸 SQL」的地方
 *
 * | 位置 | 为什么 |
 * | --- | --- |
 * | `models()` 的 `latestOnly` | `version = (SELECT MAX(version) …)` 是**相关子查询**，谓词层只有「一列 vs 一个值」 |
 * | `models()` 的 `referenceCount` | 同一条语句里的标量子查询（每个模型一行一个计数），端口没有「同行内子查询」入口 |
 * | `publishModel()` 的 `COALESCE(MAX(version), 0)` | 聚合取标量；`count()` 只回总数 |
 *
 * 替代方案都是「把候选行全读回 JS 再算」。`latestOnly` 那样做会让「物模型库首页」
 * 从一次索引扫描变成「把整张 `iot_model_document` 拖过来」—— 这张表的 `document`
 * 是几 KB 到几十 KB 的 JSON，而默认 limit 是 500。所以这三处保留 SQL，但列名、
 * 参数、方言差异仍然各自只有一处（见各方法上的注释）。
 */
import { nodeVisible } from './graph-visibility.ts'
import { createHash } from 'node:crypto'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  placeholderOf,
  textOf,
  type Db,
  type FieldFilter,
  type OrmSession,
  type QueryOptions, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type {
  ComponentDefinitionView,
  ComponentSaveInput,
  ModelRow,
  ModelDocumentView,
  ModelPublishInput,
  ProtocolConfiguration,
  ProtocolPoint,
} from '../model/component-model.ts'
import { bindId } from '@zjarlin/entity-model/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import type {
import { nodeVisible } from './graph-visibility.ts'

/**
 * 本域要的连接面。
 *
 * 四项，各有不可替代的用处：
 *
 * - `queries()` / `queriesIn()` —— 谓词读端口（池上 / 事务内）；
 * - `inserts*` / `updates*` / `deletes*` —— 按描述符的写端口，列名由描述符给；
 * - `transaction()` —— 发布/保存/删除都要「节点行 + 业务行 + 边」同事务；
 * - `query()` —— `latestOnly` 与 `referenceCount` 两处相关子查询（见文件头）。
 *
 * `dialect()` 也收：三条裸 SQL 的占位符风格按方言生成（PG 是 `$1`、sql.js 是 `?`），
 * 而 `namedResultOf(await db.client().rawSql())` 直通驱动、不做风格转换 —— 手写会得到「换个方言全是语法错」。
 */
export interface ComponentDbConnection
  extends Pick<
    Db,
    'queries' | 'queriesIn' | 'insertsIn' | 'updatesIn' | 'deletesIn' | 'transaction' | 'query' | 'dialect' | 'client'
  > {}

const CATALOG = 'IotComponentCatalog'
const MODEL = 'IotModelDocument'
const NODE = 'IotNode'
const RELATION = 'BaseNodeRelation'
const INSTANCE = 'IotComponentInstance'

const MODEL_EDGE = 'MODEL'
const COMPONENT_KIND = 'COMPONENT_DEFINITION'
const MODEL_KIND = 'MODEL'
const MAX_LIST_LIMIT = 1000

/** 组件行的投影（`componentViewOf()` 一次要用到的全部列）。 */
const COMPONENT_PROPERTIES = ['id', 'componentKey', 'title', 'protocolConfiguration'] as const

/**
 * 物模型行的投影。
 *
 * `document` 在 PG 上是 `jsonb`、sql.js 上是 TEXT；用计算列在 SQL 侧 `cast(… as text)`，
 * 两条方言给出同一份原文 —— 直投影会让 PG 交对象、sql.js 交字符串，调用点就得
 * 两种形状都处理（`JSON.parse(object)` 直接抛）。
 */
const MODEL_PROPERTIES = ['id', 'modelKey', 'version', 'title'] as const
const MODEL_COMPUTED = { document: textOf('document').fn } as const

@Single()
export class ComponentCatalogService {
  private readonly db: ComponentDbConnection

  constructor(@inject(GRM_DB) connection: Db) {
    this.db = connection
  }

  // ---------------------------------------------------------------- 读

  /**
   * `GET /iot/component?keyword=&limit=`。
   *
   * `limit` 由调用点按 Kotlin `limit ?: 500` 填好，这里再 `coerceIn(1, 1000)`：
   * 下游 SQL 的 `LIMIT` 在 `WHERE`（租户 + 归档 + 关键词）之后生效，所以截断也
   * 必须在**可见性过滤之后**，否则「库里前 N 行里恰好有被归档的」会让返回条数
   * 少于 `limit`，而 JVM 会继续往后取。
   */
  async list(
    keyword: string | null,
    limit: number,
    tenantId: string | null,
  ): Promise<readonly ComponentDefinitionView[]> {
    // 原实现是一条 `catalog inner join node left join MODEL 边` 的语句。谓词端口没有
    // join 入口，所以拆成「可见组件 → MODEL 边」两段，`leftJoin` 的语义由第二段
    // 查不到时 `modelId` 缺席表达。
    const filters: FieldFilter[] = []
    const trimmed = keyword?.trim() ?? ''
    if (trimmed.length > 0) {
      // 原 SQL 是 `LOWER(col) LIKE '%kw%'`；判据层的 `anyContains` 就是
      // `or(ilike(a), ilike(b))`，与 `LOWER(...) LIKE` 在两种方言上同义
      // （见 `tgm-ext/backend/like.ts` 的对拍表）。
      filters.push({ kind: 'anyContains', properties: ['componentKey', 'title'], value: trimmed })
    }
    const catalogRows = await this.rowsOf<{
      readonly id: unknown
      readonly componentKey: unknown
      readonly title: unknown
      readonly protocolConfiguration: unknown
    }>(null, CATALOG, COMPONENT_PROPERTIES, {
      filters,
      // 租户与归档在 `iot_node` 上，只能挂在 `IotNode` 的查询上（见 ①）。
      orders: [
        { property: 'title', direction: 'asc' },
        { property: 'componentKey', direction: 'asc' },
      ],
    })
    // ① 可见组件：未归档 + 租户可见。`innerJoin node` 的语义 = 查不到就整行消失。
    const visible = await this.visibleNodeIds(null, catalogRows.map((row) => String(row.id)), tenantId)
    const kept = catalogRows.filter((row) => visible.has(String(row.id)))
    if (kept.length === 0) return []
    // ② MODEL 边：`leftJoin`（没有边时 `modelId` 是空串，与 Kotlin 的 `String(row.model_id ?? '')` 同）。
    const edges = await this.rowsOf<{ readonly fromNodeId: unknown; readonly toNodeId: unknown }>(
      null,
      RELATION,
      ['fromNodeId', 'toNodeId'],
      {
        filters: [
          { kind: 'oneOf', property: 'fromNodeId', value: kept.map((row) => String(row.id)) },
          { kind: 'equals', property: 'relation', value: MODEL_EDGE },
        ],
      },
    )
    const modelOf = new Map(edges.map((edge) => [String(edge.fromNodeId), String(edge.toNodeId)]))
    return kept
      .slice(0, clampLimit(limit))
      .map((row) => componentViewOf(row, modelOf.get(String(row.id)) ?? null))
  }

  /** `GET /iot/component/models?keyword=&latestOnly=&limit=`。 */
  async models(
    keyword: string | null,
    latestOnly: boolean,
    limit: number,
    tenantId: string | null,
  ): Promise<readonly ModelDocumentView[]> {
    const trimmed = keyword?.trim() ?? ''
    const cap = clampLimit(limit)
    // `latestOnly` 要相关子查询，只能走裸 SQL（理由见文件头）。走裸 SQL 时
    // 「可见节点」这一段也必须用 SQL 表达 —— 子查询的 WHERE 就是同一份判据，
    // 所以两者**必须**同源，否则「首页只显示最新版」与「点进去看得到」会不一致。
    if (latestOnly) {
      return await this.modelsLatest(keyword, cap, tenantId)
    }
    const filters: FieldFilter[] = []
    if (trimmed.length > 0) {
      filters.push({ kind: 'anyContains', properties: ['modelKey', 'title'], value: trimmed })
    }
    const rows = await this.rowsOf<ModelRow>(null, MODEL, MODEL_PROPERTIES, {
      filters,
      orders: [
        { property: 'title', direction: 'asc' },
        { property: 'modelKey', direction: 'asc' },
        { property: 'version', direction: 'desc' },
      ],
      computed: MODEL_COMPUTED,
    })
    const visible = await this.visibleNodeIds(null, rows.map((row) => String(row.id)), tenantId)
    const kept = rows.filter((row) => visible.has(String(row.id))).slice(0, cap)
    return await this.withReferenceCounts(kept)
  }

  /** `GET /iot/component/models/{id}`。 */
  async model(id: string, tenantId: string | null): Promise<ModelDocumentView> {
    const bound = bindId(id) ?? id
    const rows = await this.rowsOf<ModelRow>(null, MODEL, MODEL_PROPERTIES, {
      filters: [{ kind: 'equals', property: 'id', value: bound }],
      computed: MODEL_COMPUTED,
    })
    const row = rows[0]
    if (row === undefined) throw businessError(400, '物模型版本不存在')
    const visible = await this.visibleNodeIds(null, [bound], tenantId)
    if (!visible.has(bound)) throw businessError(400, '物模型版本不存在')
    const [view] = await this.withReferenceCounts([row])
    if (view === undefined) throw businessError(400, '物模型版本不存在')
    return view
  }

  // ---------------------------------------------------------------- 写

  /**
   * `POST /iot/{device,product}/assembly/models`：发布一个新的物模型版本。
   *
   * ## 语义以 JVM 实测为准：**客户端给的 `key` 就是模型键**
   *
   * 修前这里写着「标识由标题派生，客户端 `key` 只在库里已存在时才沿用」，并为此
   * 写了个 `resolvePublishKey()` 加一份单测。真库逐条实测（`:48099`）**不是**这样：
   *
   * | 提交 | JVM |
   * | --- | --- |
   * | `key: "kA"` | 200，`key = "kA"`、`version = 1` |
   * | 再发一次 `key: "kA"` | 200，`key = "kA"`、`version = 2` |
   * | `key: "kB"` | 200，`key = "kB"`、`version = 1`（完全独立的一条模型）|
   * | `key: ""` / `"1"` / `"中"` / `" a"` / `"a/b"` / 129 字符 | 400 `模型键格式不合法` |
   *
   * 也就是说「派生」这件事在服务端根本不存在 —— 前端在创建向导里按标题生成一个
   * 候选键、用户可以改，落库的就是用户看到的那个。服务端只做**格式**校验。
   *
   * ## 判定顺序（实测）：`key` 格式 → 文档是对象 → 文档 schema
   *
   * | 提交 | JVM |
   * | --- | --- |
   * | `key: ""` + `document: "[1]"` | 400 `模型键格式不合法`（键那一句在前）|
   * | `key: "k"` + `document: ""` / `"[1]"` / `"42"` / `"null"` | 400 `物模型必须是 JSON 对象` |
   * | `key: "k"` + `document: {}` | 400 `: required property '@context' not found` |
   * | `key: "k"` + `document: {"@context": <非 WoT 值>}` | 400 `/@context: string found, array expected；…` |
   * | `key: "k"` + 合法 TM | 200 |
   *
   * ## 一处**有意**的偏离：文档 schema 只校验到「必需键」这一层
   *
   * JVM 把文档喂给 W3C 官方的 `tm-json-schema-validation.json`（随 jar 打进来，
   * 48 KB），于是任一字段不合 schema 都会回一长串 `/properties/x: …；/actions/y: …`。
   * TS 侧只复刻**必需键**与 `@context` 的常量值这两条（`document@context` 与
   * `@type`），其余交给下游解析 —— 理由是：
   *
   * - schema 的报错文案是 Jackson 的路径串拼接，逐字复刻要求把 48 KB schema 与
   *   ajv 的错误路径格式一起搬过来，收益只在「错误信息更细」；
   * - 平台其余部分（`assembly-plan.ts`、`EffectiveModelService`）本来就定下「坏文档
   *   按空处理，不让整张装配页 500」，一条端点比其它端点严会在装配时冒出更难查的错。
   *
   * 台账第 91 条记了这条偏离与它的影响面。
   */
  async publishModel(input: ModelPublishInput, tenantId: string | null): Promise<ModelDocumentView> {
    // ① 键格式（**先于**文档）：与物模型文档里的键同一条规则，服务端唯一判定处。
    const key = (input.key ?? '').trim()
    if (!MODEL_KEY_PATTERN.test(key) || key !== (input.key ?? '')) {
      throw businessError(400, '模型键格式不合法')
    }
    // ② 文档必须是 JSON 对象（不是数组、标量、`null`，也不是解析不了的串）。
    const definition = parseObject(input.document, '物模型必须是 JSON 对象')
    // ③ 文档 schema 的两条必需键。JVM 先报缺 `@context`，再报缺 `@type`。
    if (definition['@context'] === undefined) {
      throw businessError(400, ": required property '@context' not found")
    }
    if (definition['@type'] === undefined) {
      throw businessError(400, ": required property '@type' not found")
    }
    // 库只收 Thing Model：`@type` 必须是 `tm:ThingModel`（设备 TD 由装配导出）。
    if (definition['@type'] !== 'tm:ThingModel') {
      throw businessError(400, '模型库接收 Thing Model，设备 TD 由装配导出')
    }
    // 标题可以为空（实测缺 `title` 是 200，落空串）；有就 trim 后落库。
    const title = typeof definition.title === 'string' ? definition.title.trim() : ''

    const id = legacyIdGenerator.next()
    const boundId = bindId(id) ?? id
    await this.db.transaction(async (session) => {
      // 同一个 key 再发就是它的下一版；新 key 从 v1 起。
      const version = (await this.latestVersion(session, key, tenantId)) + 1
      // 文档里的 id 改写成本平台 URN。
      definition.id = `urn:iot:model:${id}`
      const normalized = JSON.stringify(definition)
      const digest = createHash('sha256').update(normalized, 'utf8').digest('hex')

      await this.db.insertsIn(session, NODE).values({
        id: boundId,
        kind: MODEL_KIND,
        tenantId,
        archived: false,
        createTime: currentTimestamp(),
      })
      await this.db.insertsIn(session, MODEL).values({
        id: boundId,
        modelKey: key,
        version,
        title,
        document: normalized,
        digest,
        createdAt: currentTimestamp(),
      })
    })
    return await this.model(id, tenantId)
  }

  /**
   * `DELETE /iot/{device,product}/assembly/models/{id}` —— Kotlin `ModelDocumentStore.delete()`。
   *
   * 与组件删除不同：引用数是 `base_node_relation(relation='MODEL')` 的入边，
   * 且共享模型（tenant_id NULL）只允许所属租户删（这里tenantId 为空时不拦）。
   */
  async removeModel(id: string, tenantId: string | null): Promise<{ readonly deleted: true }> {
    await this.db.transaction(async (session) => {
      const node = bindId(id) ?? id
      // ① 节点行：未归档 + 租户可见，取 `tenantId` 一列判「共享」。
      const owners = await this.rowsOf<{ readonly tenantId: unknown }>(session, NODE, ['tenantId'], {
        filters: [{ kind: 'equals', property: 'id', value: node }],
        where: nodeVisible(tenantId),
      })
      const owner = owners[0]
      if (owner === undefined) throw businessError(400, '物模型版本不存在')
      if (tenantId !== null && owner.tenantId === null) {
        throw businessError(400, '共享模型只能由所属租户删除')
      }
      // ② 引用数：`base_node_relation` 的入边（同一个计数也出现在列表中）。
      const used = await this.referenceCount(node)
      if (used > 0) {
        throw businessError(400, `该模型版本仍被 ${used} 个产品、设备或组件引用，请先解除引用并保存配置`)
      }
      // ③ 软删节点（模型行不可变，触发器守着 UPDATE/DELETE）。
      await this.db.updatesIn(session, NODE).where({ id: node }).set({ archived: true })
    })
    return { deleted: true }
  }

  /** `POST /iot/component` —— 新建/更新组件定义。 */
  async save(input: ComponentSaveInput, tenantId: string | null): Promise<ComponentDefinitionView> {
    const protocol = input.protocol
    const driver = protocol?.driverId?.trim() ?? ''
    if (driver.length === 0) throw businessError(400, '请选择组件协议')
    if ((protocol.protocolCode ?? '').trim().length === 0) {
      throw businessError(400, '协议标识不能为空')
    }

    const id = await this.db.transaction(async (session) => {
      // 只确认模型存在（未归档 + 租户可见）。组件的职责是「一种协议 + 一个物模型」：
      // 属性清单由物模型文档给出，寄存器地址、倍率、偏移是设备侧 plc4x 上下文的绑定，
      // 不在组件里定义。所以这里**不**再按 `protocol.properties` 逐点校验物模型 ——
      // 那会把「设备接哪台表」的现场知识混进租户级定义。
      const model = await this.modelRow(session, input.modelId, tenantId)
      parseObject(model.document, '物模型文档格式不合法')

      const title = input.title?.trim() || String(model.title)
      const key = componentKey(`${protocol.protocolCode}-${String(model.modelKey)}`)
      // 新建或更新都只存协议种类：历史行里的模板地址在下次保存时一并清掉，
      // 免得「改了一次组件」之后旧的寄存器地址还留在租户级定义里继续误导别人。
      const protocolJson = JSON.stringify(normalizeProtocol(protocol))

      const isUpdate = input.id !== undefined && input.id !== null
        && input.id.length > 0 && !input.id.startsWith('draft:')
      const id = isUpdate ? input.id! : legacyIdGenerator.next()
      const boundId = bindId(id) ?? id

      if (isUpdate) {
        await this.db.updatesIn(session, CATALOG).where({ id: boundId }).set({
          componentKey: key,
          title,
          protocolConfiguration: protocolJson,
          updatedAt: currentTimestamp(),
        })
      } else {
        await this.db.insertsIn(session, NODE).values({
          id: boundId,
          kind: COMPONENT_KIND,
          tenantId,
          archived: false,
          createTime: currentTimestamp(),
        })
        await this.db.insertsIn(session, CATALOG).values({
          id: boundId,
          componentKey: key,
          title,
          protocolConfiguration: protocolJson,
          createdAt: currentTimestamp(),
          updatedAt: currentTimestamp(),
        })
      }
      // singleLink：先删该组件的 MODEL 边，再插一条指向本次模型。
      await this.db.deletesIn(session, RELATION).where({ fromNodeId: boundId, relation: MODEL_EDGE })
      const edgeNo = legacyIdGenerator.next()
      await this.db.insertsIn(session, RELATION).values({
        id: bindId(edgeNo) ?? String(edgeNo),
        fromNodeId: boundId,
        // `model.id` 是 `unknown`（原始行）：先按 `String()` 归一。雪花号在这里已经是
        // 投影 `cast(… as text)` 的产物，二次 `Number()` 会丢精度。
        toNodeId: bindId(String(model.id)) ?? String(model.id),
        relation: MODEL_EDGE,
        graphId: null,
        graphVersion: 1,
        slot: '',
        createTime: currentTimestamp(),
      })
      return id
    })
    return await this.componentById(id, tenantId)
  }

  /** `DELETE /iot/component/{id}` —— 仍被引用则拒绝，否则软删节点。 */
  async remove(id: string, tenantId: string | null): Promise<{ readonly deleted: true }> {
    await this.db.transaction(async (session) => {
      const node = bindId(id) ?? id
      const owned = await this.rowsOf<{ readonly id: unknown }>(session, NODE, ['id'], {
        filters: [{ kind: 'equals', property: 'id', value: node }],
        where: nodeVisible(tenantId),
      })
      if (owned.length === 0) throw businessError(400, '组件不存在')
      // 「仍被引用」是 `iot_component_instance(catalog_id, archived = false)` 的行数：
      // 一个组件实例行就是一次引用，`count()` 正是要看的总数。
      const used = await this.db.queriesIn<{ readonly id: unknown }>(session, INSTANCE, ['id']).count({
        filters: [
          { kind: 'equals', property: 'catalogId', value: node },
          { kind: 'equals', property: 'archived', value: false },
        ],
      })
      if (used > 0) {
        throw businessError(400, `该组件仍被 ${used} 个产品清单或设备装配引用，请先取消勾选并保存`)
      }
      await this.db.updatesIn(session, NODE).where({ id: node }).set({ archived: true })
    })
    return { deleted: true }
  }

  // ---------------------------------------------------------------- 私有

  /**
   * 一条读：`queries()` / `queriesIn()` 的 `list()`。
   *
   * `session` 为 `null` 走池上端口、否则走事务内端口 —— 两个入口共用这一个方法，
   * 是因为它们的判据 / 投影 / 排序形状完全相同，差别只有「语句落在哪条连接上」。
   * 合并成两个方法（`rowsOf` / `rowsOfIn`）会让每个调用点自己选，而**选错**的症状
   * 是「事务里写完立刻读，读到旧值」——那条缺陷在用例里只表现为一个对不上的数字。
   */
  private async rowsOf<Row>(
    session: OrmSession | null,
    model: string,
    properties: readonly string[],
    options: QueryOptions = {},
  ): Promise<readonly Row[]> {
    const port = session === null
      ? this.db.queries<Row>(model, properties)
      : this.db.queriesIn<Row>(session, model, properties)
    return await port.list(options)
  }

  /** 这批节点里**租户可见且未归档**的那些 id（`nodeVisible()` 的判据）。 */
  private async visibleNodeIds(
    session: OrmSession | null,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set()
    const rows = await this.rowsOf<{ readonly id: unknown }>(session, NODE, ['id'], {
      filters: [{ kind: 'oneOf', property: 'id', value: ids }],
      where: nodeVisible(tenantId),
    })
    return new Set(rows.map((row) => String(row.id)))
  }

  /** 单组件读取（保存后回读用），带 MODEL 边与租户过滤。 */
  private async componentById(id: string, tenantId: string | null): Promise<ComponentDefinitionView> {
    const bound = bindId(id) ?? id
    const rows = await this.rowsOf<{
      readonly id: unknown
      readonly componentKey: unknown
      readonly title: unknown
      readonly protocolConfiguration: unknown
    }>(null, CATALOG, COMPONENT_PROPERTIES, {
      filters: [{ kind: 'equals', property: 'id', value: bound }],
    })
    const row = rows[0]
    if (row === undefined) throw businessError(400, '组件不存在')
    // `innerJoin iot_node`：未归档 + 租户可见。
    const visible = await this.visibleNodeIds(null, [bound], tenantId)
    if (!visible.has(bound)) throw businessError(400, '组件不存在')
    const edges = await this.rowsOf<{ readonly toNodeId: unknown }>(null, RELATION, ['toNodeId'], {
      filters: [
        { kind: 'equals', property: 'fromNodeId', value: bound },
        { kind: 'equals', property: 'relation', value: MODEL_EDGE },
      ],
    })
    return componentViewOf(row, edges[0] === undefined ? null : String(edges[0].toNodeId))
  }

  /** 取模型行（含 modelKey / title / document），供 save 校验点位与派生 key。 */
  private async modelRow(session: OrmSession, id: string, tenantId: string | null): Promise<ModelRow> {
    const bound = bindId(id) ?? id
    const rows = await this.rowsOf<ModelRow>(session, MODEL, MODEL_PROPERTIES, {
      filters: [{ kind: 'equals', property: 'id', value: bound }],
      computed: MODEL_COMPUTED,
    })
    const row = rows[0]
    if (row === undefined) throw businessError(400, '物模型版本不存在')
    const visible = await this.visibleNodeIds(session, [bound], tenantId)
    if (!visible.has(bound)) throw businessError(400, '物模型版本不存在')
    return row
  }

  /**
   * 某个 `model_key` 在**该租户 scope** 下已发布的最大版本号（没有就 0）。
   *
   * 走裸 SQL：`COALESCE(MAX(version), 0)` 是聚合取标量，谓词端口只有
   * 「匹配哪些行 / 取哪些列」。替代方案是把该键的所有版本读回 JS 取最大值 ——
   * 那是把可能几百行的 `document`（每行几 KB）拖过来只为算一个整数。
   *
   * 判据里的租户是 `nodeOfTenant()` 的语义（**属于**而不是**能看到**）：
   * 共享模型的版本号不能与租户模型的版本号混在一条序列上，否则同一 `model_key`
   * 会在两个 scope 里各跳各的号。Kotlin 原文是 `tenant_id IS NOT DISTINCT FROM ?`。
   */
  private async latestVersion(session: OrmSession, candidate: string, tenantId: string | null): Promise<number> {
    if (candidate.length === 0 || !MODEL_KEY_PATTERN.test(candidate)) return 0
    const tenantClause = tenantId === null ? 'n.tenant_id IS NULL' : 'n.tenant_id = ' + this.placeholder(2)
    const rows = namedResultOf<{ readonly latest: unknown }>(await session.sql.rawSql(
      `SELECT COALESCE(MAX(m.version), 0) AS latest`
      + ` FROM iot_model_document m JOIN iot_node n ON n.id = m.id`
      + ` WHERE m.model_key = ${this.placeholder(1)} AND n.archived = false AND ${tenantClause}`,
      tenantId === null ? [candidate] : [candidate, tenantId],
    ))
    return Number(rows.rows[0]?.latest ?? 0)
  }

  /**
   * 「这个模型版本被多少个未归档节点引用」（Kotlin `MODEL_REFERENCES`）。
   *
   * 走裸 SQL，但只回**一个整数**：`base_node_relation` 的入边可能上千条，读回来
   * 再 `length` 等于把一张边表搬进内存只为一行数字。
   */
  private async referenceCount(modelId: string): Promise<number> {
    const rows = namedResultOf<{ readonly used: unknown }>(await this.db.client().rawSql(
      `SELECT COUNT(*) AS used FROM base_node_relation ref`
      + ` JOIN iot_node ref_owner ON ref_owner.id = ref.from_node_id`
      + ` WHERE ref.to_node_id = ${this.placeholder(1)} AND ref.relation = ${this.placeholder(2)}`
      + ` AND ref_owner.archived = false`,
      [modelId, MODEL_EDGE],
    ))
    return Number(rows.rows[0]?.used ?? 0)
  }

  /** 给一批模型行补上 `referenceCount`（列表每行都要，逐条一条 COUNT）。 */
  private async withReferenceCounts(rows: readonly ModelRow[]): Promise<readonly ModelDocumentView[]> {
    const views: ModelDocumentView[] = []
    for (const row of rows) {
      views.push(modelViewOf(row, await this.referenceCount(String(row.id))))
    }
    return views
  }

  /**
   * `latestOnly` 的那一支：`version = (SELECT MAX(version) …)` 是相关子查询。
   *
   * 走裸 SQL，且**必须与 `models()` 走同一份判据** —— 否则「首页只显示最新版」与
   * 「点进去看得到」会出现不一致（Kotlin 侧也是同一句话里的子查询，天然同源）。
   * 子查询里的 `vn.archived = false AND (vn.tenant_id IS NULL OR vn.tenant_id = ?)`
   * 就是 `nodeVisible()` 的那两列，逐字照抄；`?` 为租户号，租户为空时整段省略。
   *
   * ## 参数顺序：只有 sql.js 在乎
   *
   * `p()` 的编号是显式的（PG `$n` / sql.js `?`），而**两种方言的要求不同**：
   *
   * - PG 的 `$n` 指名道姓，`$3` 写在 `$1` 前面也照配第 3 个参数；
   * - sql.js 的 `?` 是位置参数，第 n 个 `?` 只能拿第 n 个参数。
   *
   * 所以「参数数组顺序与 SQL 文本里 `?` 的出现顺序不一致」**只在 sql.js 上错**
   * （实测：把这里 `reference_count` 子查询的 `p()` 挪到后面，PG 用例仍全绿、
   * sql.js 用例立刻红）。下面每段注释标的是它在这句话里**第几个 `?`**，
   * 改动时不要只看 PG。
   *
   * 这条容易记反（本改造过程中就先写反过一次），所以两方言的用例都留着：
   * `assembly-read-sqljs.test.ts` 抓位置错位，`assembly-read-postgres.test.ts`
   * 抓「PG 上才有的形状」（别名折叠、`timestamptz` 比较、`jsonb` 判定）。
   */
  private async modelsLatest(
    keyword: string | null,
    limit: number,
    tenantId: string | null,
  ): Promise<readonly ModelDocumentView[]> {
    const params: unknown[] = []
    const p = (value: unknown): string => {
      params.push(value)
      return this.placeholder(params.length)
    }
    // ① 这句话里的第一个 `?`：`reference_count` 子查询的 `relation`。
    //    它在 SELECT 列表里，所以**文本**上出现最早 —— sql.js 的第 1 个 `?` 就是它。
    const referenceCount = `(SELECT COUNT(*) FROM base_node_relation ref`
      + ` JOIN iot_node ref_owner ON ref_owner.id = ref.from_node_id`
      + ` WHERE ref.to_node_id = m.id AND ref.relation = ${p(MODEL_EDGE)}`
      + ` AND ref_owner.archived = false)`
    // ② 子查询里的租户：`nodeVisible()` 的租户那一位。
    const subqueryTenant = tenantId === null
      ? ''
      : ` AND (vn.tenant_id IS NULL OR vn.tenant_id = ${p(tenantId)})`
    // ③ 外层租户。子查询只回答「这个键的最新版是哪一版」，而「这个版本对我可见吗」
    //    是另一句话 —— 少了它，同键下属于别人的最新版会顶替共享版本出现在列表里。
    //    注意是 `AND`：它接在 `WHERE n.archived = false` 之后，写成第二段 `WHERE`
    //    是语法错（这条也踩过，`near "WHERE": syntax error`）。
    const outerTenant = tenantId === null
      ? ''
      : ` AND (n.tenant_id IS NULL OR n.tenant_id = ${p(tenantId)})`
    // ④ 关键字：两个占位符（两列同一个模式）。
    //    `LOWER(col) LIKE ?` 而不是 `ILIKE`：中文在两种方言上都是逐字比较，ASCII
    //    的小写折叠交给 `LOWER()` —— 它在 PG 与 SQLite 上都存在，`ILIKE` 只在 PG 上。
    const pattern = `%${(keyword ?? '').trim().toLowerCase()}%`
    const keywordClause = (keyword ?? '').trim().length === 0
      ? ''
      : ` AND (LOWER(m.model_key) LIKE ${p(pattern)} OR LOWER(m.title) LIKE ${p(pattern)})`
    // ⑤ 这句话里最后一个 `?`：`LIMIT`。
    const limitClause = ` LIMIT ${p(limit)}`

    // 别名**必须加双引号**：PostgreSQL 对未加引号的标识符做小写折叠，`AS modelKey`
    // 出来的键是 `modelkey` —— 于是 `row.modelKey` 恒 `undefined`、`key` 变空串，
    // 而 sql.js 不折叠大小写，这个错在那边完全看不出来。`tgm-ext/backend/select.ts`
    // 的投影自己一律加引号，手写裸 SQL 时这一条要照做。
    const rows = namedResultOf<ModelRow & { readonly reference_count: unknown }>(await this.db.client().rawSql(
      `SELECT CAST(m.id AS TEXT) AS "id", m.model_key AS "modelKey", m.version AS "version",`
      + ` m.title AS "title",`
      + ` CAST(m.document AS TEXT) AS "document",`
      + ` ${referenceCount} AS "reference_count"`
      + ` FROM iot_model_document m JOIN iot_node n ON n.id = m.id`
      + ` WHERE n.archived = false`
      + ` AND m.version = (SELECT MAX(v.version) FROM iot_model_document v`
      + `   JOIN iot_node vn ON vn.id = v.id`
      + `   WHERE v.model_key = m.model_key AND vn.archived = false${subqueryTenant})`
      + outerTenant
      + keywordClause
      + ` ORDER BY m.title ASC, m.model_key ASC, m.version DESC`
      + limitClause,
      params,
    ))
    return rows.rows.map((row) => modelViewOf(row, Number(row.reference_count)))
  }

  /**
   * 第 `index`（从 1 开始）个占位符。
   *
   * 裸 SQL 要自己数占位符：PG 是 `$1`，sql.js 是 `?`。手写会得到「换个方言全是
   * 语法错」——`namedResultOf(await db.client().rawSql())` 直通驱动、不做风格转换。`index` 由调用点按
   * 「已经 push 了几个参数」推，写错一位的症状是参数错位（那是**静默**的错数据）。
   */
  private placeholder(index: number): string {
    // `PlaceholderStyle` 与方言不是同一个枚举：`numbered`（`$n`）只出现在 PG 上，
    // sql.js 用位置参数 `?`。与 `driver/postgres.ts` / `driver/sqljs.ts` 各自声明的
    // `placeholder` 一致 —— 那两处是**唯一**事实来源，这里只是同一个判断。
    return placeholderOf(this.db.dialect() === 'postgres' ? 'numbered' : 'positional', index)
  }
}

// -------------------------------------------------------------------- 工具

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 500
  return Math.max(1, Math.min(MAX_LIST_LIMIT, Math.trunc(limit)))
}

/**
 * 组件行 → 响应项。
 *
 * `modelId` 单独传而不是从行上读：MODEL 边是另一张表（原 SQL 是 `leftJoin`），
 * 端口没有 join，两段查完在这里合。`null` = 没有边 = 空串（Kotlin
 * `String(row.model_id ?: "")` 同）。
 */
function componentViewOf(
  row: { readonly id: unknown; readonly componentKey: unknown; readonly title: unknown; readonly protocolConfiguration: unknown },
  modelId: string | null,
): ComponentDefinitionView {
  return {
    id: String(row.id),
    key: String(row.componentKey ?? ''),
    title: String(row.title ?? ''),
    modelId: modelId ?? '',
    protocol: parseProtocol(row.protocolConfiguration),
  }
}

function modelViewOf(row: ModelRow, referenceCount: number): ModelDocumentView {
  const view: ModelDocumentView = {
    id: String(row.id),
    key: String(row.modelKey ?? ''),
    version: Number(row.version),
    title: String(row.title ?? ''),
    document: String(row.document ?? ''),
  }
  return Number.isFinite(referenceCount) ? { ...view, referenceCount } : view
}

/**
 * 读侧：协议种类 + **存量模板点位**。
 *
 * 改造前建好的组件在 `protocol_configuration` 里还留着寄存器地址。读回它们是为了
 * 让存量迁移有据可查（旧装配条目那一列要显示「当时带了几条模板点位」），不是
 * 让它们继续参与采集 —— 装配保存与设备接入都不再读这一份地址。
 */
function parseProtocol(value: unknown): ProtocolConfiguration {
  const parsed = parseObject(value, '组件协议格式不合法') as unknown as ProtocolConfiguration
  return {
    driverId: String(parsed.driverId ?? ''),
    protocolCode: String(parsed.protocolCode ?? ''),
    properties: parseLegacyPoints(parsed.properties),
  }
}

/**
 * 写侧：**只留协议种类**。
 *
 * `properties` 恒为空数组 —— 组件的职责是「一种协议 + 一个物模型」，寄存器地址、
 * 倍率与偏移是设备侧 plc4x 上下文的绑定。任何一次保存都会把存量模板地址清空，
 * 免得「改了一次组件」之后旧地址还留在租户级定义里继续误导别人。
 */
function normalizeProtocol(value: ProtocolConfiguration): ProtocolConfiguration {
  return {
    driverId: String(value.driverId ?? ''),
    protocolCode: String(value.protocolCode ?? ''),
    properties: [],
  }
}

/** 存量模板点位：字段口径与改造前一致，坏行按「没有这一位」处理。 */
function parseLegacyPoints(value: readonly ProtocolPoint[] | null | undefined): readonly ProtocolPoint[] {
  if (!Array.isArray(value)) return []
  return value.map((point) => ({
    key: String(point?.key ?? ''),
    ...(typeof point?.readAddress === 'string' && point.readAddress.length > 0
      ? { readAddress: point.readAddress }
      : {}),
    ...(typeof point?.writeAddress === 'string' && point.writeAddress.length > 0
      ? { writeAddress: point.writeAddress }
      : {}),
    scale: Number.isFinite(point?.scale) ? Number(point.scale) : 1,
    offset: Number.isFinite(point?.offset) ? Number(point.offset) : 0,
  }))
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

/** 模型键格式：与物模型文档里的键同一条规则（后端唯一判定处）。 */
const MODEL_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

/**
 * 标题 → 模型键的**候选值**（前端创建向导用它预填可编辑的键输入框）。
 *
 * 服务端**不再**用它派生落库的键：实测 JVM 直接用客户端传来的 `key`（见
 * {@link publishModel} 的表）。这里保留导出只为「同一份规则」——前端预填与
 * 后端格式校验（`MODEL_KEY_PATTERN`）必须能互相通过。
 */
export function modelKeyOf(title: string): string {
  return identifierFromName(title)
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
