/**
 * 装配工作台写侧：`PUT /iot/{device,product}/assembly?id=`（Kotlin `AssemblyWriter.save()`）。
 *
 * 一次保存就是一张小图的原子重建，顺序与 Kotlin 一致：
 *   乐观锁 → 组件库回填 → MODEL/PRODUCT 单边 → 组件实例 → 现场连接 →
 *   组件连接边 → 交互实例/绑定 → iot_assembly_state(revision+1) → 回读。
 *
 * 与 Kotlin 的差异（有意为之，且不影响前端契约）：
 * - PostgreSQL 的 reuse path 在事务内用 `FOR UPDATE` 锁住装配状态行；SQLite 的写事务
 *   本身串行，不加该子句。只比较 revision 而不锁行时，READ COMMITTED 下两个并发
 *   保存都能读到旧 revision 并先后提交。
 * - 保存期只做 JVM `client.validate()` 的**离线**那一半（驱动/协议码/地址解析）。
 *   真实建链与试读属于采集 worker，HTTP 进程不为了保存装配去连现场设备。
 * - 不按协议补点，也不让协议配置继续携带寄存器：组件与本体协议都只表达「讲哪种
 *   协议」，寄存器地址、倍率与偏移是设备侧的 plc4x 上下文绑定，只由「接入」页按
 *   实例写入。存量模板地址在回填与落库时都归一成空数组；读侧仍保留它们，用于迁移
 *   提示与旧条目审计。
 * - 连接内容变更时不给其它引用该连接的装配自增 revision（Kotlin 会做），
 *   避免跨装配的隐式乐观锁失效；本装配自身的 revision 照常 +1。
 *
 * 所有编号以十进制字符串写入（`bindId`），避免 sql.js 把雪花号舍成 double。
 */
import { bindId } from '@zjarlin/entity-model/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  GRM_DB,
  placeholderOf,
  SqlDialect,
  type Db,
  type FieldFilter,
  type OrmSession,
  type QueryOptions,
} from '@zjarlin/tgm-ext/backend'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import { assemblyOwnerAssetId } from '../assembly-id.ts'
import { parseJsonPreservingNumbers, stringifyJsonPreservingNumbers } from '../../shared/json-fidelity.ts'
import type {
  AssemblyConfiguration,
  AssemblyView,
  ComponentInstance,
  ComponentProtocol,
  ConnectionConfiguration,
  ModelDocument,
} from '../../shared/assembly.ts'
import { driversOf } from '@zjarlin/iot-driver-ui/backend/catalog'
import { driverDescriptorsForRequest, loadEnabledDriverSourcesLenient } from '@zjarlin/iot-driver-ui/backend/runtime'
import { AssemblyViewService } from './assembly-view-service.ts'
import { compileAssemblyPlan, eventDataSchemasOf, validateConditionEventSchemas } from './assembly-plan.ts'
import {
  loadRuntimeDriverValidators,
  validateConnection,
  validateEnabledEventBindings,
  validateEventConnections,
} from './connection-validation.ts'
import type { RuntimeDriverValidationEntry } from './connection-validation.ts'
import { nodeVisible } from './graph-visibility.ts'
import { instantiateProtocols, loadModelLookup } from './protocol-instantiation.ts'
import { coreConflicts, hasCapabilities, invalidIdentifiers, sectionsOf, serializeSections } from '../../shared/private-model.ts'
import { eventSubscriptionOf } from '../../shared/event-binding.ts'

const NODE = 'IotNode'
const RELATION = 'BaseNodeRelation'
const STATE = 'IotAssemblyState'
const COMPONENT = 'IotComponentInstance'
const CONNECTION = 'IotConnection'
const INTERACTION = 'IotInteractionInstance'
const BINDING = 'IotInteractionBinding'
const LATEST = 'IotAggregateLatest'
const CATALOG = 'IotComponentCatalog'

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

/**
 * 写侧要的连接面。
 *
 * 读一律走 `queriesIn(session, 模型名, 属性名)`（谓词读端口 + {@link FieldFilter}），
 * 写一律走 `insertsIn` / `updatesIn` / `deletesIn` —— 四条都是**按描述符**的端口：
 * 调用点只写属性名（驼峰），列名、`bigint` 的 `cast(… as text)` 都由命名策略与投影端口给。
 *
 * 为什么不是 `saveModelOnSession()`：那条要求模型已在宿主的模型注册表里，而本服务写的
 * 是图节点一族（`iot_node` 与它下面挂的行），按描述符写就够；少一层「模型漏注册、
 * 运行期才炸」的可能。读侧的 `queriesIn` 仍要模型存在 —— 那一位由宿主的实体贡献提供，
 * 与本服务无关。
 */
export interface AssemblyWriteDbConnection
  extends Pick<Db, 'connection' | 'client' | 'transaction' | 'queries' | 'queriesIn' | 'insertsIn' | 'updatesIn' | 'deletesIn'> {}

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

/** `iot_node` 的一行：本服务只读它的 `tenantId`。 */
interface NodeOwnerRow {
  readonly tenantId: unknown
}

/** `iot_assembly_state` 的一行：本服务只读它的 `revision`。 */
interface StateRow {
  readonly revision: unknown
}

/** 组件定义回填出来的四列（Kotlin `ComponentCatalog.resolve()` 的投影）。 */
interface CatalogEntry {
  readonly componentKey: unknown
  readonly title: unknown
  readonly modelId: unknown
  readonly protocolConfiguration: unknown
}

/** `iot_component_catalog` 的一行（与 {@link CatalogEntry} 同一批列，只是 `modelId` 还要另取）。 */
interface CatalogRow {
  readonly id: unknown
  readonly componentKey: unknown
  readonly title: unknown
  readonly protocolConfiguration: unknown
}

@Single()
export class AssemblyWriteService {
  private readonly db: AssemblyWriteDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = connection
  }

  /** `PUT /assembly`：保存成功返回新的完整 `AssemblyView`（与 Kotlin 一致）。 */
  async save(
    kind: Kind,
    id: string,
    input: AssemblyConfiguration,
    tenantId: string | null,
  ): Promise<AssemblyView> {
    input = {
      ...input,
      components: input.components ?? [],
      connections: input.connections ?? [],
      properties: input.properties ?? [],
      actions: input.actions ?? [],
      events: input.events ?? [],
    }
    // 原生事件必须有非空事件源地址。OPC UA 的 EventNotifier 与 MQTT 主题都拒绝空地址，
    // 放过去只会在运行期按退避反复重试，页面却显示「已保存」。这里在写侧直接给 400，
    // 让配置错误停在保存动作上，而不是变成一个永不成功的后台任务。
    for (const event of input.events) {
      const subscription = eventSubscriptionOf(event)
      if (subscription !== undefined && subscription.address.trim() === '') {
        throw businessError(400, `事件源地址不能为空：${event.key}`)
      }
    }
    // 私有能力在**落库之前**先判：键形状不合法、或与本体模型同名，都要让保存失败。
    // 这层判据放在写侧而不是只在前端校验 —— 装配还能从 HTTP 直调保存，而
    // 「同一段内两个同名能力」在组合时会被静默覆盖，事后从页面上看不出来。
    const privateSections = sectionsOf(input.privateModel)
    const invalid = invalidIdentifiers(privateSections)
    if (invalid.length > 0) throw businessError(400, `私有能力标识不合法：${invalid.join('、')}`)
    await this.db.transaction(async (session) => {
      const manager = session
      const node = await this.ownerNode(manager, kind, id, tenantId)
      const nodeParam = bindId(node) ?? node

      // `iot_assembly_state` 的主键就是 `owner_id`：一条 `equals` 够定位。
      // 条件里**不**手写 `cast(owner_id as text) = …` —— 参数在两种方言上都按列的
      // 类型比较（见 `tgm-ext/backend/select.ts` 文件头「比较不 cast」那一段）。
      const stateRows = await this.lockedStateRows(manager, nodeParam)
      const stateRow = stateRows[0]
      const currentRevision = textOrNull(stateRow?.revision) ?? '0'
      if (currentRevision !== String(input.expectedRevision ?? '0')) {
        throw businessError(400, '装配已被修改，请刷新后重试')
      }

      const components = await this.resolveComponents(manager, input.components, tenantId)
      // 协议自洽性校验（驱动已安装、连接协议对得上、产品不绑现场连接）。
      //
      // 与 Kotlin `assemblyProtocols()` 的分叉：**不再按模板补点**。组件的职责是
      // 「一种协议 + 一个物模型」，寄存器地址与倍率/偏移是设备侧的 plc4x 上下文绑定，
      // 由「接入」页按实例写入。补点会把现场地址复制进装配、再反向锁住「换一台表
      // 要改组件」的旧路径，而组件是租户级共享的。
      const modelLookup = await loadModelLookup(
        this.db,
        manager,
        [input.modelId, ...components.map((component) => component.modelId)],
        tenantId,
      )
      // 私有能力与本体模型同处一个无前缀命名空间：同名键必须在这里拒绝，
      // 不能等 `composeInteractions()` 的「组合后的能力标识冲突」——
      // 那句文案说的是「组件与本体撞了」，而这一条是「你自己给本体起了两个同名属性」。
      const coreDocument = input.modelId === undefined || input.modelId === null
        ? null
        : modelLookup(input.modelId)
      const conflicts = coreConflicts(coreDocument, input.privateModel)
      if (conflicts.length > 0) {
        throw businessError(400, `私有能力与本体物模型重名：${conflicts.join('、')}`)
      }
      // 本体协议也走同一条落库边界。`instantiateProtocols()` 只读协议种类，不读模板
      // 地址；在它之前归一，后面的保存、回读与采集计划都不会再看到旧寄存器。
      const coreProtocol = protocolKindOf(input.protocol)
      // 已启用的源码驱动必须在保存期参与协议匹配：它们不在静态 `allDrivers()` 里，
      // 只读静态表会把「刚在矩阵里启用的协议」判成未安装。这里只读落库声明，
      // 不执行源码；坏声明行由宽松读取跳过，不会挡住其它装配保存。
      const driverDescriptors = await driverDescriptorsForRequest(this.db)
      const assemblyDrivers = driversOf(driverDescriptors)
      input = {
        ...input,
        // 计划编译与落库必须用同一批组件实例。`resolveComponents()` 会按组件库
        // 回填 `key / title / protocol / modelId`（组件库可以发布新模型版本，而
        // 已保存实例的 MODEL 边仍是旧版本）；只把回填结果交给 `saveComponents()`
        // 而让 `configuration.components` 留着请求里的旧 `modelId`，会出现
        // 「模型文档按 v2 加载、实例仍按 v1 组合」，保存期误报「属性不存在」。
        components: [...components],
        protocol: coreProtocol,
        properties: instantiateProtocols(
          kind,
          { ...input, protocol: coreProtocol },
          components,
          assemblyDrivers,
          modelLookup,
        ),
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
      //
      // 「只在 `tenant_id IS NULL` 时补」这句不能写成 `where({ tenantId: null })`：
      // 更新端口把条件渲染成 `tenant_id = ?`，而 `= NULL` 在两种方言上恒为 NULL
      // （命中 0 行，症状是「租户没补上」而不是报错）。`UpdatePort` 也没有谓词入口，
      // 所以先读再写 —— 两条语句在同一个事务会话上，别人的写入挤不进来。
      if (currentRevision === '0' && tenantId !== null) {
        const owners = await this.rowsOf<NodeOwnerRow>(manager, NODE, ['tenantId'], {
          filters: [{ kind: 'equals', property: 'id', value: nodeParam }],
        })
        if (textOrNull(owners[0]?.tenantId) === null) {
          await this.db.updatesIn(manager, NODE).where({ id: nodeParam }).set({ tenantId })
        }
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

      // Kotlin `AssemblyWriter.save()` 在写完图数据、状态落库之前，以「本次保存有本体
      // 模型或至少一个组件」为条件跑一次 `reader.plan()`；这一步与 `enabled` 无关，
      // 停用草稿同样要过完整计划校验。Kotlin 允许「无模型、无组件、但带点位/动作/事件」
      // 的草稿，所以不能改成无条件的 `compileAssemblyPlan()`。编译抛错时外层事务整体
      // 回滚，revision 保持原值。
      const planModelIds = [...new Set([
        input.modelId,
        ...components.map((component) => component.modelId),
      ])].filter((modelId): modelId is string => typeof modelId === 'string' && modelId.length > 0)
      // 计划编译只读 `document`；`key` / `version` / `title` 由读侧负责展示，
      // 这里不为了三个不参与判据的字段再发一轮查询。
      const planModels: ModelDocument[] = planModelIds.flatMap((modelId) => {
        const document = modelLookup(modelId)
        return document === null
          ? []
          : [{ id: modelId, key: '', version: 1, title: '', document }]
      })
      if (
        (input.modelId !== undefined && input.modelId !== null)
        || components.length > 0
      ) {
        const plan = compileAssemblyPlan({
          owner: { kind: kind === 'device' ? 'DEVICE' : 'PRODUCT', id },
          nodeId: node,
          revision: nextRevision(currentRevision),
          configuration: input,
          models: planModels,
          interactions: [],
        })

        // Kotlin 字节码 `963..1406`：只有「装配启用且该连接启用」时才比较协议码，
        // 并在同一条件内调 `client.validate()` 做离线地址准备。停用草稿整段跳过。
        // 两者都不建链；真实建链、读写与重连属于采集 worker。
        if (input.enabled === true) {
          // 运行期驱动的 `convertAddress()` 只有执行源码才拿得到。保存是受信运维的
          // 显式动作，且一条坏源码不应挡住其它内置协议配置 —— 装载失败的条目从
          // 校验集合里消失，该协议连接会按「驱动未安装」如实报错。
          const runtimeDrivers = await runtimeValidatorsOf(this.db)
          for (const connection of input.connections) {
            if (connection.enabled !== true) continue
            validateConnection(connection, plan, runtimeDrivers)
          }
        }
      }

      if (input.enabled === true) {
        // 事件绑定不依赖计划编译：私有能力装配可能没有本体模型或组件，但 worker
        // 仍按 `configuration` 建订阅。两项检查都只读本次请求，停用草稿整段跳过。
        // 原生事件只能落在声明 `EVENTS` 的连接上，前端按目录过滤，HTTP 直调仍可
        // 绕过；条件事件用标量载荷，物模型若把它声明成对象/数组，运行期会逐条丢弃。
        // 这里排在协议码/地址校验之后，已有错误文案优先。目录用同一次保存请求的
        // 声明（含已启用运行期源码驱动），避免保存期与 worker 看到两套协议表。
        validateEnabledEventBindings(input)
        validateEventConnections(input, driverDescriptors)
        validateConditionEventSchemas(input, eventDataSchemasOf({
          configuration: input,
          models: planModels,
        }))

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
        // 纯事件设备没有点位也应有采集任务：worker 会为原生订阅建立事件任务。
        // 条件事件已经在 validateEnabledEventBindings() 里要求可读点位，因此这里
        // 只把「已启用连接上的合法原生订阅」作为可读点位的替代。
        const hasNativeEventSource = (input.events ?? []).some((event) => {
          if (eventSubscriptionOf(event) === undefined) return false
          const connectionIndex = input.connections.findIndex(
            (connection) => connection.id === event.connectionId || connection.name === event.connectionId,
          )
          const connection = input.connections[connectionIndex]
          if (connection === undefined || connection.enabled !== true) return false
          const local = cleanId(connection.id) ?? `draft:connection:${connectionIndex}`
          const target = connectionIds.get(local)
          return target !== undefined && activeConnections.has(target)
        })
        if (!hasReadablePoint && !hasNativeEventSource) {
          throw businessError(400, '启用采集前请配置至少一个可读点位和启用的连接')
        }
      }

      const coreConnection = cleanId(input.connectionId)
      const boundCore = coreConnection === null ? null : connectionIds.get(coreConnection) ?? null
      if (coreConnection !== null && boundCore === null) {
        throw businessError(400, '本体连接不在当前装配中')
      }

      // Kotlin `AssemblyWriter` 字节码 `1671..1746`：停用且三类交互全空时连草稿都不算，
      // 直接拒绝。这条判据排在 enabled 可读点位检查之后、返回视图之前。
      //
      // 私有能力也算「配置了物模型」：`compileAssemblyPlan()` 的同一档判据已经把
      // `privateModel` 算进去（见 `assembly-plan.ts` ②），这里若只数三类绑定，就会
      // 出现「只有私有属性、没有点位/动作/事件」的合法模板被保存侧拦下、而计划编译
      // 会放行的分叉。判据只有一份来源，两处显式引用同一个函数。
      if (
        input.enabled !== true
        // 组件本身就是物模型的来源：只勾了组件、还没在接入页填地址的草稿
        // 必须能保存，否则「组件只管定义」的新语义在第一次装配时就卡住。
        // 地址与可读点位的校验分别由计划编译和「启用采集」分支负责。
        && (input.components ?? []).length === 0
        && (input.properties ?? []).length === 0
        && (input.actions ?? []).length === 0
        && (input.events ?? []).length === 0
        && !hasCapabilities(privateSections)
      ) {
        throw businessError(400, '请先配置物模型')
      }

      const protocolJson = input.protocol === undefined || input.protocol === null
        ? null
        : stringifyJsonPreservingNumbers(input.protocol)
      const revision = nextRevision(currentRevision)
      // 三段都空 → 存 NULL（读侧恒出 `privateModel: null`）；否则按固定段序序列化，
      // 让「保存后立刻读回」与上一次提交逐字节相同（`useAssembly` 的脏标记靠这个）。
      const privateModel = serializeSections(privateSections)
      const state = {
        revision,
        enabled: input.enabled === true,
        protocolConfiguration: protocolJson,
        connectionId: bindId(boundCore),
        privateModel,
      }
      // 存在性直接用开头那次读的结果：本事务里没有任何分支会插 `iot_assembly_state`
      // （只有这里插），再查一次只会拿到同一行。原实现为此多发了一条语句。
      if (stateRow === undefined) {
        await this.db.insertsIn(manager, STATE).values({ ownerId: nodeParam, ...state })
      } else {
        await this.db.updatesIn(manager, STATE).where({ ownerId: nodeParam }).set(state)
      }
    })
    return this.views.view(kind, id, tenantId)
  }

  /** `POST /iot/{kind}/assembly/stop`：停用采集并自增 revision（Kotlin `AssemblyWriter.stop()`）。 */
  async stop(kind: Kind, id: string, tenantId: string | null): Promise<AssemblyView> {
    await this.db.transaction(async (session) => {
      const manager = session
      const node = await this.ownerNode(manager, kind, id, tenantId)
      const nodeParam = bindId(node) ?? node
      const stateRows = await this.lockedStateRows(manager, nodeParam)
      const revision = nextRevision(textOrNull(stateRows[0]?.revision) ?? '0')
      // 没有 state 行时这条更新命中 0 行 —— 与 Kotlin 的 `update … where owner_id = ?` 同义。
      await this.db.updatesIn(manager, STATE).where({ ownerId: nodeParam }).set({ enabled: false, revision })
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
    tenantId: string | null,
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
      // 私有能力是**型号的一部分**：产品上定义的私有属性是「这种型号都有这个点」，
      // 套用模具时就该整份带过来（点位地址仍留空，由现场在接入页填）。
      // `...source.configuration` 已经带过来了，这里显式写一次是为了让「有意保留」
      // 与「顺手漏写」在 diff 上区分开 —— 它曾经真的漏过。
      privateModel: source.configuration.privateModel ?? null,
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
    // 这里**不再**顺手同步 `iot_device.product_id`：
    //
    // - 那一列在 PG 上是「导入归档专用」（迁移里的列注释：`Import archive only;
    //   current product relation is iot_node_link PRODUCT.`），生产库上全是 NULL；
    // - SQLite 迁移链里**没有**这一列（见 `iot-device/backend/entities.ts` 文件头第 2 条），
    //   于是按属性名写它在 sql.js 上直接 `no such column`；
    // - 列表页的 `productId` 走视图 `iot_device_product_link`，而那条视图是从
    //   `base_node_relation(relation='PRODUCT')` 投影出来的 —— `save()` 刚写的就是那条边。
    //
    // 也就是说这次同步既是死写、又与实体声明矛盾；删掉它不改变任何读路径的结果。
    return view
  }

  /**
   * 在事务内读取装配状态行；PostgreSQL 上同时取 `FOR UPDATE` 行锁。
   *
   * 乐观锁的「读 revision → 比较 → 写」必须是原子段。PG 默认 READ COMMITTED 下，
   * 两个并发保存都会读到同一个旧 revision，随后各自写入，后提交的覆盖前者而
   * 不发冲突。SQLite 的写事务由单写连接串行化，没有同等的读-写窗口，因此不追加
   * 该子句；`FOR UPDATE` 在 SQLite 上还是语法错。
   *
   * 这里不建行也锁不了行 —— 首次保存（revision `'0'`）没有状态行可锁，但两个
   * 「首次保存」都插同主键，唯一约束会让后提交的一方失败，由调用方刷新重试。
   */
  private async lockedStateRows(
    manager: OrmSession,
    ownerId: unknown,
  ): Promise<readonly StateRow[]> {
    const style = this.db.connection().placeholder
    const lock = new SqlDialect(() => this.db.connection().dialect).forUpdate()
    const rows = await manager.query<StateRow>(
      // 原始 SQL 绕过读端口的 `bigint -> text` 投影；不显式 CAST 的话 sql.js 会把
      // 19 位 revision 读成 double，下一次加一从舍入后的值起步。
      `SELECT CAST(revision AS TEXT) AS revision FROM iot_assembly_state`
      + ` WHERE owner_id = ${placeholderOf(style, 1)}${lock}`,
      [ownerId],
    )
    return rows.rows
  }

  // ------------------------------------------------------------------ owner

  /**
   * 与 `AssemblyViewService.ownerNodeId()` 同口径，但在事务的 manager 上执行。
   * 两档文案与业务码见那边的注释（`产品或设备不存在` / `资产尚未建立图身份或无权访问`，
   * 都是 400 —— 不是 `AssemblyReader.requireOwner()` 那句 403）。
   */
  private async ownerNode(
    manager: OrmSession,
    kind: Kind,
    id: string,
    tenantId: string | null,
  ): Promise<string> {
    const sourceEntity = kind === 'device' ? 'IotDevice' : 'IotProduct'
    const sourceTable = kind === 'device' ? 'iot_device' : 'iot_product'
    // 与 `AssemblyViewService.ownerNodeId()` 同一个入口：`id` 还是原文时先过
    // `toLongOrNull()`（Kotlin `owner.id.toLongOrNull()`）。放在这里而不是路由入口，
    // 是因为 JVM 把这一档排到 `call.receive<T>()` **之后**（见 `../assembly-id.ts`）。
    const assetId = assemblyOwnerAssetId(id)

    // ① 资产存在且未删除（Kotlin `@LogicalDeleted` → `deleted = 0`）。
    const assets = await this.rowsOf<{ readonly id: unknown }>(manager, sourceEntity, ['id'], {
      filters: [
        { kind: 'equals', property: 'id', value: assetId },
        { kind: 'equals', property: 'deleted', value: 0 },
      ],
    })
    if (assets.length === 0) throw businessError(400, '产品或设备不存在')

    // ② 找到图节点（Kotlin `AssemblyDatabase.owner`）。
    const nodes = await this.rowsOf<{ readonly id: unknown }>(manager, NODE, ['id'], {
      filters: [
        { kind: 'equals', property: 'sourceType', value: sourceTable },
        { kind: 'equals', property: 'sourceId', value: assetId },
      ],
      where: nodeVisible(tenantId),
    })
    const value = nodes[0]?.id
    if (value === undefined || value === null) throw businessError(400, '资产尚未建立图身份或无权访问')
    return String(value)
  }

  // ------------------------------------------------------------- components

  /** Kotlin `ComponentCatalog.resolve()`：按 catalogId 回填 key/title/model/protocol。 */
  private async resolveComponents(
    manager: OrmSession,
    values: readonly ComponentInstance[],
    tenantId: string | null,
  ): Promise<readonly ResolvedComponent[]> {
    const slots = new Set<string>()
    const resolved: ResolvedComponent[] = []
    // 原实现是一条 `catalog inner join node left join MODEL 边` 的语句。`db.queries()`
    // 按**一个模型**声明投影、没有 join 入口（见 `tgm-ext/backend/query.ts` 文件头），
    // 所以拆成「按去重后的主键批量取主行 → 再取可见节点 → 再取 MODEL 边」三段，
    // 与 `protocol-instantiation.ts` 的 `loadModelLookup()` 同一处置。
    //
    // 批量而不是逐条：一次保存最多 100 个组件，逐条三段就是 300 次往返，而这三段的
    // 判据完全相同 —— 差别只有 `in (…)` 的集合大小。
    const requested = [...new Set(values.map((value) => cleanId(value.catalogId)))]
      .filter((id): id is string => id !== null && !id.startsWith('draft:'))
    const catalogs = await this.catalogsOf(manager, requested, tenantId)
    for (const value of values) {
      const catalogId = cleanId(value.catalogId)
      const entry = catalogId === null || catalogId.startsWith('draft:')
        ? null
        : catalogs.get(catalogId) ?? null
      if (catalogId !== null && !catalogId.startsWith('draft:') && entry === null) {
        throw businessError(400, '组件不存在')
      }
      const key = entry === null
        ? String(value.key ?? '')
        : String(entry.componentKey ?? '')
      const instanceKey = String(value.instanceKey ?? '').trim().length > 0
        ? String(value.instanceKey)
        : nextInstanceKey(key, slots)
      const slot = `${key}.${instanceKey}`
      if (slots.has(slot)) throw businessError(400, '组件实例键不能重复')
      slots.add(slot)
      // 组件目录的读侧会保留存量模板地址（迁移提示与旧组件审计要用），但地址属于
      // 设备侧的 plc4x 上下文绑定。回填到装配时只取协议种类，免得「在组件库里看过
      // 一眼旧数据」就把寄存器重新带回设备实例。
      const protocol = protocolKindOf(entry === null
        ? value.protocol
        : parseJson<ComponentProtocol>(entry.protocolConfiguration))
      resolved.push({
        ...value,
        key,
        instanceKey,
        title: entry === null ? String(value.title ?? '') : String(entry.title ?? ''),
        modelId: entry === null ? String(value.modelId ?? '') : String(entry.modelId ?? ''),
        protocol,
        nodeId: '',
      })
    }
    return resolved
  }

  /**
   * `catalogId → { componentKey, title, modelId, protocolConfiguration }`。
   *
   * 三段的判据与原来那条 join 逐条对齐：
   * 1. 组件定义存在（`iot_component_catalog.id in (…)`）；
   * 2. 对应的 `iot_node` **未归档**且租户可见 —— 原来写成 `innerJoin`，所以命中不了
   *    就等于「组件不存在」，这里靠「不存在于 map」表达同一件事；
   * 3. `MODEL` 边是 `leftJoin`：没有边时 `modelId` 为 `null`（调用方回落成 `''`）。
   */
  private async catalogsOf(
    manager: OrmSession,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<ReadonlyMap<string, CatalogEntry>> {
    const entries = new Map<string, CatalogEntry>()
    if (ids.length === 0) return entries
    const rows = await this.rowsOf<CatalogRow>(manager, CATALOG, [
      'id', 'componentKey', 'title', 'protocolConfiguration',
    ], { filters: [{ kind: 'oneOf', property: 'id', value: [...ids] }] })
    if (rows.length === 0) return entries

    const catalogIds = rows.map((row) => String(row.id))
    const visible = await this.rowsOf<{ readonly id: unknown }>(manager, NODE, ['id'], {
      filters: [{ kind: 'oneOf', property: 'id', value: catalogIds }],
      where: nodeVisible(tenantId),
    })
    const allowed = new Set(visible.map((row) => String(row.id)))
    if (allowed.size === 0) return entries

    const edges = await this.rowsOf<{ readonly fromNodeId: unknown; readonly toNodeId: unknown }>(
      manager,
      RELATION,
      ['fromNodeId', 'toNodeId'],
      {
        filters: [
          { kind: 'oneOf', property: 'fromNodeId', value: [...allowed] },
          { kind: 'equals', property: 'relation', value: MODEL_EDGE },
        ],
      },
    )
    // 一条组件定义理论上只有一条 MODEL 边；多条时取数据库返回的第一条（与原 join 一致）。
    const modelOf = new Map<string, string>()
    for (const edge of edges) {
      const from = String(edge.fromNodeId)
      if (!modelOf.has(from)) modelOf.set(from, String(edge.toNodeId))
    }
    for (const row of rows) {
      const id = String(row.id)
      if (!allowed.has(id)) continue
      entries.set(id, {
        componentKey: row.componentKey,
        title: row.title,
        modelId: modelOf.get(id) ?? null,
        protocolConfiguration: row.protocolConfiguration,
      })
    }
    return entries
  }

  /** Kotlin `AssemblyComponents.saveComponents()`：组件实例与 COMPONENT 边。 */
  private async saveComponents(
    manager: OrmSession,
    owner: string,
    values: readonly ResolvedComponent[],
    tenantId: string | null,
  ): Promise<readonly string[]> {
    const previousRows = await this.rowsOf<{ readonly toNodeId: unknown }>(manager, RELATION, ['toNodeId'], {
      filters: [
        { kind: 'equals', property: 'fromNodeId', value: bindId(owner) ?? owner },
        { kind: 'equals', property: 'relation', value: COMPONENT_EDGE },
      ],
    })
    const previous = new Set(previousRows.map((row) => String(row.toNodeId ?? '')))

    const ids: string[] = []
    for (const value of values) {
      const supplied = cleanId(value.id)
      const existing = supplied !== null && !supplied.startsWith('draft:') && previous.has(supplied)
        ? supplied
        : null
      const nodeId = existing ?? await this.createNode(manager, 'COMPONENT', owner, tenantId)
      const catalogId = cleanId(value.catalogId)
      // 再归一一次：`catalogId` 缺席的旧条目、HTTP 直调与旧前端都可能带着模板地址，
      // 落库边界只接受协议种类。这里不报错而是清空，是为了让存量装配能正常重存。
      const protocol = protocolKindOf(value.protocol)
      const fields = {
        componentKey: String(value.key ?? ''),
        instanceKey: String(value.instanceKey ?? ''),
        title: String(value.title ?? ''),
        protocolConfiguration: protocol === null ? null : stringifyJsonPreservingNumbers(protocol),
        catalogId: catalogId === null || catalogId.startsWith('draft:') ? null : catalogId,
        archived: false,
      }
      await this.upsertRow(manager, COMPONENT, nodeId, fields)
      await this.singleLink(manager, nodeId, cleanId(value.modelId), MODEL_EDGE)
      ids.push(nodeId)
      value.nodeId = nodeId
    }

    await this.deleteEdges(manager, { from: owner, relation: COMPONENT_EDGE })
    for (let index = 0; index < ids.length; index++) {
      await this.insertEdge(manager, owner, ids[index]!, COMPONENT_EDGE, {
        slot: `${values[index]!.key}.${values[index]!.instanceKey}`,
        sort: index,
      })
    }
    const removed = [...previous].filter((id) => !ids.includes(id))
    for (const id of removed) {
      await this.db.updatesIn(manager, COMPONENT).where({ id }).set({ archived: true })
      await this.archiveNode(manager, id)
    }
    return ids
  }

  // ------------------------------------------------------------- connections

  /** Kotlin `AssemblyConnections.saveConnections()`：连接行 + USES_CONNECTION 边。 */
  private async saveConnections(
    manager: OrmSession,
    owner: string,
    values: readonly ConnectionConfiguration[],
    tenantId: string | null,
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
      // 图节点主键是 bigint。只有十进制 id 才可能指向已有节点；前端新建连接使用
      // `draft:<uuid>`，HTTP 调用方也可能给 `events` 这类本地标识。把本地标识送进
      // PostgreSQL bigint 比较会直接 22P02，而正确语义是按新连接落库。
      const existing = supplied !== null && /^\d+$/.test(supplied)
        ? await this.nodeOfKind(manager, supplied, 'CONNECTION', tenantId)
        : null
      const nodeId = existing ?? await this.createNode(manager, 'CONNECTION', owner, tenantId)
      await this.upsertRow(manager, CONNECTION, nodeId, {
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
    for (const nodeId of nodeIds) await this.insertEdge(manager, owner, nodeId, USES_CONNECTION_EDGE)
    return result
  }

  private async nodeOfKind(
    manager: OrmSession,
    id: string,
    kind: string,
    tenantId: string | null,
  ): Promise<string | null> {
    const rows = await this.rowsOf<{ readonly id: unknown }>(manager, NODE, ['id'], {
      filters: [
        { kind: 'equals', property: 'id', value: id },
        { kind: 'equals', property: 'kind', value: kind },
      ],
      where: nodeVisible(tenantId),
    })
    return rows.length === 0 ? null : String(rows[0]!.id)
  }

  // -------------------------------------------------------------- interactions

  /**
   * Kotlin `AssemblyDatabase.saveInteractions()`。交互身份由「owner + kind + identifier」
   * 决定；identifier 是去掉组件前缀后的原始键，前缀只体现在图的 from 边上。
   */
  private async saveInteractions(
    manager: OrmSession,
    owner: string,
    componentNodes: readonly string[],
    components: readonly ResolvedComponent[],
    input: AssemblyConfiguration,
    connectionIds: ReadonlyMap<string, string>,
    tenantId: string | null,
  ): Promise<void> {
    const owners = [owner, ...componentNodes]
    // 原实现是一条 `r inner join iot_interaction_instance i on i.id = r.to_node_id` 的语句，
    // 拆成两段：先取交互边，再按去重后的目标 id 一条 `oneOf` 取回 kind / identifier。
    // `innerJoin` 的语义（目标行不存在就不算）由第二段查不到时跳过表达。
    const edgeRows = await this.rowsOf<{ readonly fromNodeId: unknown; readonly toNodeId: unknown }>(
      manager,
      RELATION,
      ['fromNodeId', 'toNodeId'],
      {
        filters: [
          { kind: 'oneOf', property: 'fromNodeId', value: owners.map((item) => bindId(item) ?? item) },
          { kind: 'oneOf', property: 'relation', value: [...INTERACTION_KINDS] },
        ],
      },
    )
    const edgeTargets = [...new Set(edgeRows.map((row) => String(row.toNodeId)))]
    const instances = edgeTargets.length === 0
      ? []
      : await this.rowsOf<{ readonly id: unknown; readonly kind: unknown; readonly identifier: unknown }>(
        manager,
        INTERACTION,
        ['id', 'kind', 'identifier'],
        { filters: [{ kind: 'oneOf', property: 'id', value: edgeTargets }] },
      )
    const instanceById = new Map(instances.map((row) => [String(row.id), row]))
    const prior: PriorInteraction[] = []
    for (const edge of edgeRows) {
      const id = String(edge.toNodeId)
      const instance = instanceById.get(id)
      if (instance === undefined) continue
      prior.push({
        id,
        ownerNodeId: String(edge.fromNodeId),
        kind: String(instance.kind),
        identifier: String(instance.identifier),
      })
    }
    const bindingRows = prior.length === 0
      ? []
      : await this.rowsOf<{ readonly fromNodeId: unknown; readonly toNodeId: unknown }>(
        manager,
        RELATION,
        ['fromNodeId', 'toNodeId'],
        {
          filters: [
            { kind: 'equals', property: 'relation', value: INTERACTION_EDGE },
            { kind: 'oneOf', property: 'toNodeId', value: prior.map((item) => item.id) },
          ],
        },
      )
    const oldBindings = new Map(bindingRows.map((row) => [String(row.toNodeId), String(row.fromNodeId)]))

    // 先清掉本装配所有交互边（绑定边不受影响），再按下述身份逐条重建。
    for (const node of owners) {
      await this.deleteEdges(manager, { from: node, kinds: [...INTERACTION_KINDS] })
    }

    const desired = this.desiredInteractions(owner, componentNodes, components, input, connectionIds)
    const retained = new Set<string>()
    const usedBindings = new Set<string>()
    // property 的完整 key → 本次落库用到的真实交互实例节点 id。
    // 首次新建的点位前端拿不到 id：读侧 view.interactions 里还没有这条交互实例，
    // Modbus 映射表只能给出 undefined，序列化后整段 id 被丢掉。而后面
    // compileAssemblyPlan() 的唯一性校验要求每条 property 的 id 非空，直接把整次
    // 保存回滚成「属性实例标识不能为空或重复」。这里保存时已经按 owner+kind+
    // identifier 解析出真实 id，回填后 compile 与回读看到的是同一个身份。
    const resolvedIds = new Map<string, string>()

    for (const item of desired) {
      const supplied = cleanId(item.suppliedId)
      const previous = supplied !== null && prior.some((row) => row.id === supplied && row.kind === 'PROPERTY')
        ? supplied
        : prior.find((row) => row.ownerNodeId === item.ownerNodeId
          && row.kind === item.kind && row.identifier === item.identifier)?.id
      const interactionId = previous ?? await this.createNode(manager, item.kind, owner, tenantId)
      await this.db.updatesIn(manager, NODE).where({ id: interactionId }).set({ archived: false })
      await this.upsertRow(manager, INTERACTION, interactionId, {
        identifier: item.identifier,
        kind: item.kind,
      })
      await this.insertEdge(manager, item.ownerNodeId, interactionId, item.kind, { slot: item.identifier })
      retained.add(interactionId)
      if (item.kind === 'PROPERTY') resolvedIds.set(item.key, interactionId)

      // `desiredInteractions` 已把局部 id 解析成图节点 id，这里不能再查一次映射。
      const target = cleanId(item.connectionId)
      const bindingId = oldBindings.get(interactionId) ?? await this.createNode(manager, 'BINDING', owner, tenantId)
      await this.upsertRow(manager, BINDING, bindingId, {
        readAddress: nullText(item.readAddress),
        writeAddress: nullText(item.writeAddress),
        scale: item.scale,
        offsetValue: item.offset,
        quadratic: item.quadratic,
        configuration: stringifyJsonPreservingNumbers(item.binding),
      })
      await this.singleLink(manager, bindingId, target, CONNECTION_EDGE)
      // 复用的 binding 还留着上一次的 INTERACTION 边；图边有唯一约束，先清再插。
      await this.deleteEdges(manager, { from: bindingId, relation: INTERACTION_EDGE })
      await this.insertEdge(manager, bindingId, interactionId, INTERACTION_EDGE)
      usedBindings.add(bindingId)
    }

    // 归档掉不再出现的交互，并清掉它们的「最新值」行（Kotlin 逐条 delete）。
    // 删除合成一条 `property_id in (…)`：同一张表的同一批主键，逐条发只是多几次往返。
    const dropped = prior.filter((row) => !retained.has(row.id)).map((row) => row.id)
    for (const id of dropped) await this.archiveNode(manager, id)
    if (dropped.length > 0) await this.db.deletesIn(manager, LATEST).whereIn('propertyId', dropped)
    for (const [interactionId, bindingId] of oldBindings) {
      if (retained.has(interactionId) && usedBindings.has(bindingId)) continue
      await this.deleteEdges(manager, { to: bindingId, relation: INTERACTION_EDGE })
    }

    // 回填真实 id 供紧随其后的 compileAssemblyPlan() 做「属性实例标识」唯一性校验。
    // 只对本次确实落库的点位回填；上游传来的伪造/过期 id 已被上面的 id 匹配逻辑
    // 换成真实节点，这里以 resolvedIds 为准。readOnly 的 interactionId 与之一致，
    // 保证「保存 → 回读」两端看到同一个属性实例身份。
    for (const point of input.properties ?? []) {
      const resolved = resolvedIds.get(String(point.key ?? ''))
      if (resolved !== undefined) (point as { id?: string }).id = resolved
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
    manager: OrmSession,
    from: string,
    to: string | null,
    relation: string,
  ): Promise<void> {
    await this.deleteEdges(manager, { from, relation })
    if (to !== null) await this.insertEdge(manager, from, to, relation)
  }

  /**
   * 删边：`from` / `to` 二选一，`relation` 与 `kinds` 各自可选（取 AND）。
   *
   * 三种形状都落在 `deletesIn()` 上（按描述符，属性名 → 列名由命名策略给）：
   * 第一个条件用 `where`，`kinds` 用 `whereIn(…, match)`。`kinds` 为空数组时
   * 端口回 0 行、不发语句 —— 与「这批关系名一个都没有」同义。
   */
  private async deleteEdges(
    manager: OrmSession,
    filter: { readonly from?: string; readonly to?: string; readonly relation?: string; readonly kinds?: readonly string[] },
  ): Promise<void> {
    if (filter.from === undefined && filter.to === undefined) {
      throw businessError(500, '删除边必须指定 from 或 to')
    }
    const port = this.db.deletesIn(manager, RELATION)
    const match = filter.from !== undefined
      ? { fromNodeId: bindId(filter.from) ?? filter.from }
      : { toNodeId: bindId(filter.to!) ?? filter.to! }
    if (filter.kinds !== undefined) {
      await port.whereIn('relation', [...filter.kinds], match)
      return
    }
    await port.where(filter.relation === undefined ? match : { ...match, relation: filter.relation })
  }

  private async archiveNode(manager: OrmSession, id: string): Promise<void> {
    await this.db.updatesIn(manager, NODE).where({ id }).set({ archived: true })
  }

  /** Kotlin `AssemblyDatabase.node()`：新建图节点，继承 owner 的租户。 */
  private async createNode(
    manager: OrmSession,
    kind: string,
    owner: string | null,
    fallbackTenantId: string | null,
  ): Promise<string> {
    let tenantId = fallbackTenantId
    if (owner !== null) {
      const rows = await this.db.queriesIn<NodeOwnerRow>(manager, NODE, ['tenantId']).list({
        filters: [{ kind: 'equals', property: 'id', value: bindId(owner) ?? owner }],
      })
      // 保留既有语义：owner 自己就是共享节点（`tenant_id IS NULL`）时回填 `'0'`，
      // 而不是把新节点也做成共享。19 位租户仍按 grm 的文本投影原样继承。
      tenantId = rows.length === 0
        ? fallbackTenantId
        : textOrNull(rows[0]!.tenantId) ?? (fallbackTenantId === null ? '0' : fallbackTenantId)
    }
    const id = legacyIdGenerator.next()
    const bound = bindId(id) ?? String(id)
    await this.db.insertsIn(manager, NODE).values({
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

  /** Kotlin `singleLink()` 的插边：关系名由调用方给，`slot` / `sort` 可选。 */
  private async insertEdge(
    manager: OrmSession,
    from: string,
    to: string,
    relation: string,
    options: { readonly slot?: string; readonly sort?: number } = {},
  ): Promise<void> {
    const id = legacyIdGenerator.next()
    await this.db.insertsIn(manager, RELATION).values({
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

  /**
   * 同一 id 的行存在则更新、否则插入。
   *
   * 为什么不是 `upsertsIn()`：那条要显式给冲突列，而这里「行身份」就是主键本身，
   * 读一次再分支更直白；也与 Kotlin `AssemblyDatabase.save()` 的「先查后写」逐条对齐。
   *
   * 读走 `queriesIn`（`id` 是 `bigint`，投影自动 `cast(… as text)`、比较按列类型），
   * 写走 `insertsIn` / `updatesIn`：值里只有模型属性名，列名由描述符给。
   */
  private async upsertRow(
    manager: OrmSession,
    entity: string,
    id: string,
    values: Record<string, unknown>,
  ): Promise<void> {
    const bound = bindId(id) ?? id
    const found = await this.db.queriesIn<{ readonly id: unknown }>(manager, entity, ['id']).list({
      filters: [{ kind: 'equals', property: 'id', value: bound }],
    })
    if (found.length === 0) {
      await this.db.insertsIn(manager, entity).values({ id: bound, ...values })
    } else {
      await this.db.updatesIn(manager, entity).where({ id: bound }).set(values)
    }
  }

  /**
   * 事务内的一条读：`queriesIn(session, 模型名, 属性名)`。
   *
   * 收成一个方法只为让调用点只写判据：属性名与模型名的口径、投影里 `bigint` 的
   * `cast(… as text)` 都由端口给（见 `tgm-ext/backend/query.ts`），调用点不再出现
   * 一个列名或一句手写 cast。
   */
  private async rowsOf<Row>(
    session: OrmSession,
    model: string,
    properties: readonly string[],
    options: QueryOptions = {},
  ): Promise<readonly Row[]> {
    return await this.db.queriesIn<Row>(session, model, properties).list(options)
  }
}

// -------------------------------------------------------------------- 工具

function nextInstanceKey(key: string, used: ReadonlySet<string>): string {
  let index = 1
  while (used.has(`${key}.instance${index}`)) index++
  return `instance${index}`
}

/**
 * 装配 revision 自增：全程在十进制字符串 / BigInt 域完成。
 *
 * `iot_assembly_state.revision` 是 `bigint`，19 位雪花号经过 `Number()` 会先舍入
 * 再绑定（`entity-model/backend/write.ts` 的 `bindId` 已把这条纪律写死）。这里
 * 如果写成 `Number(current) + 1`，越过 2^53 后会出现「保存成功但 revision 没变」，
 * 乐观锁下一次比较仍命中旧值，两个并发保存都能过。
 */
function nextRevision(current: string): string {
  return (BigInt(current) + 1n).toString()
}

function cleanId(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  return value
}

/**
 * 协议配置只保留「讲哪种协议」。
 *
 * 组件定义与本体协议都不接受新的寄存器地址，但库里、旧前端草稿与 HTTP 直调仍可能
 * 带着改造前的模板点位。写侧统一在落库前归一：`driverId` / `protocolCode` 原样保留，
 * `properties` 恒为空数组。读侧（`assembly-view-service.ts`）仍能读出存量地址，
 * 那是为了给迁移与审计留证据；双方的分工在这一点上刻意不同。
 */
function protocolKindOf(value: ComponentProtocol | null | undefined): ComponentProtocol | null {
  if (value === null || value === undefined) return null
  return {
    driverId: String(value.driverId ?? ''),
    protocolCode: String(value.protocolCode ?? ''),
    properties: [],
  }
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
    return parseJsonPreservingNumbers(text) as T
  } catch {
    return null
  }
}


/**
 * 请求侧读取已启用源码驱动并装载校验器。
 *
 * 宽松读目录（坏声明跳过）+ 逐条尝试装载：失败一条只从集合里消失。这个组合让
 * 「一条坏源码」的可见后果收敛到它自己的协议，而不是让所有装配保存 500。
 * 采集 worker 的路径仍使用严格读取，那里必须响亮失败。
 */
async function runtimeValidatorsOf(
  db: Pick<AssemblyWriteDbConnection, 'connection' | 'client'>,
): Promise<readonly RuntimeDriverValidationEntry[]> {
  const sources = await loadEnabledDriverSourcesLenient(db)
  return await loadRuntimeDriverValidators(sources)
}
