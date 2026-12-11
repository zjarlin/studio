/**
 * 装配保存时的协议一致性校验。
 *
 * 组件的职责止于「一种协议 + 一个物模型」：它定义有哪些属性，不定义这些属性
 * 从哪个寄存器来。寄存器地址、倍率、偏移这类 plc4x 上下文绑定属于**设备**，
 * 只能在「接入」页按实例填写（落 `iot_interaction_binding`）。
 *
 * 因此这里与 Kotlin `ComponentProtocols.kt` 的 `instantiate()` 有一处**刻意的
 * 语义分叉**：不再按协议模板补点。Kotlin 那套「模型页填模板地址、设备绑连接时
 * 复制一份」把现场知识存在了租户级组件里，换一台表要改组件、改了还会影响所有
 * 引用它的设备 —— 正是本轮要拆开的东西。存量装配里已有的点位原样保留，
 * 不会被覆盖也不会被丢弃。
 *
 * 仍然保留的校验（它们与地址无关，属于装配自身的自洽性）：
 * - 产品不能绑定现场连接，也不能启用采集；
 * - 有协议就必须有物模型，且驱动已安装、协议码一致；
 * - 已有本体/组件点位必须挂在同类连接上，且连接协议与组件协议一致。
 */
import { dsl } from '@ts-grm/core'
import { bindId } from '@zjarlin/entity-model/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { textOf, type Db, type FieldFilter, type OrmSession } from '@zjarlin/tgm-ext/backend'
import type {
  AssemblyConfiguration,
  ComponentInstance,
  ConnectionConfiguration,
  DriverDescriptor,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { normalizeProtocolName } from '@zjarlin/plc4x-ts/shared'
import { sectionsOf } from '../../shared/private-model.ts'

export type AssemblyKind = 'device' | 'product'

type ModelLookup = (modelId: string) => string | null

const MODEL = 'IotModelDocument'
const NODE = 'IotNode'

/**
 * 按 Kotlin `models.get(connection, modelId).document` 的口径预读物模型文档：
 * 文档节点须未归档且对当前租户可见；缺失的 id 不进 map，由补点校验报错。
 * 与 `AssemblyViewService.view()` 读 models 的过滤条件一致（§⑨）。
 *
 * ## 为什么是两条语句而不是一条 JOIN
 *
 * 原实现 `from iot_model_document m inner join iot_node n on n.id = m.id` 在
 * `db.queries()` 上写不出来 —— 那条端口按**一个模型**声明投影，没有 join 入口
 * （见 `tgm-ext/backend/query.ts` 文件头）。本仓既有的处置是「先取主行，再按去重后
 * 的主键一条 `oneOf` 取回关联行」（`system-user` 的 `dept-read.ts`、
 * `system-sms` 的读侧都是这一形）。这里照抄：先按 `id in (…)` 取文档，再用
 * `oneOf` 过滤节点，最后按节点的**返回序**过滤文档。
 *
 * 顺序与 JOIN 版不同：JOIN 版按数据库给的连接顺序，这里是「先文档、后节点」。
 * 调用方只把它当 id → 文档的查找表用（`(id) => documents.get(id) ?? null`），
 * 不依赖遍历顺序，所以这个差别不可观测。
 *
 * `session` 只影响「语句落在哪条连接上」：事务里传 `OrmSession`，池上传
 * `null` —— 两者用同一套判据与投影，不存在第二份实现。
 */
export async function loadModelLookup(
  db: Pick<Db, 'queries' | 'queriesIn'>,
  session: OrmSession | null,
  modelIds: readonly (string | null | undefined)[],
  tenantId: string | null,
): Promise<ModelLookup> {
  const ids = [...new Set(modelIds)].filter(
    (id): id is string => typeof id === 'string' && id.trim().length > 0,
  )
  const documents = new Map<string, string>()
  if (ids.length === 0) return (id) => documents.get(id) ?? null

  const bound = ids.map((id) => bindId(id) ?? id)
  const docFilters: readonly FieldFilter[] = [{ kind: 'oneOf', property: 'id', value: bound }]
  // `document` 在 PG 上是 `jsonb`、sql.js 上是 TEXT。直接投影裸列时 PG 交回的是
  // **已解析的对象**，`String(object)` 得到 `"[object Object]"` → `parseDocument()` 解不出
  // properties → 补点时一律报「属性不在物模型中：<key>」（实测：装配保存 400，
  // 而模型/组件页看起来一切正常）。所以必须走 `textOf('document')` 计算列，
  // 与 `assembly-view-service.ts` ⑨ 段、`component-catalog-service.ts` 的 `MODEL_COMPUTED`
  // 同一条处置 —— 这两处早就有这个 cast，只有这里漏了。
  const docs = await port(db, session)<{ readonly id: unknown; readonly document: unknown }>(
    MODEL,
    ['id'],
  ).list({ filters: docFilters, computed: { document: textOf('document').fn } })
  if (docs.length === 0) return (id) => documents.get(id) ?? null

  // 节点侧：未归档 + 租户可见（`tenant_id IS NULL OR tenant_id = :tenantId`）。
  // 后一条在 `FieldFilter` 里表达不了「OR」，所以走 `where` 构造器 —— 与
  // `system-tenant` 的 `resolve()`、`system-message` 的 `keyword/readStatus` 同一处置。
  //
  // 租户为 null 时**不加任何租户条件**（Kotlin 的 `tenantId` 可空，null 表示不过滤）。
  // 也不能退化成 `equals: null`：`= NULL` 恒为 NULL，会静默命中 0 行。
  //
  // `id` 不能省：`oneOf` 是这批 id 的边界，少了它就是「读全表节点」。
  const visible = await port(db, session)<{ readonly id: unknown }>(NODE, ['id']).list({
    filters: [{ kind: 'oneOf', property: 'id', value: bound } satisfies FieldFilter],
    where: (table) => {
      const typed = table as unknown as { readonly archived: { eq(value: unknown): unknown } }
      if (tenantId === null) return typed.archived.eq(false) as never
      const tenant = table as unknown as { readonly tenantId: { isNull(): unknown; eq(value: unknown): unknown } }
      return dsl.and(
        typed.archived.eq(false) as never,
        dsl.or(tenant.tenantId.isNull() as never, tenant.tenantId.eq(tenantId) as never) as never,
      ) as never
    },
    orders: [{ property: 'id', direction: 'asc' }],
  })
  const allowed = new Set(visible.map((row) => String(row.id)))
  for (const row of docs) {
    const id = row.id === null || row.id === undefined ? null : String(row.id)
    if (id === null || !allowed.has(id)) continue
    // `document` 是 jsonb：PG 的 pg 驱动交回的是**已解析的 JS 对象**，sql.js 侧是
    // JSON 文本。这里统一成文本再交给 parseDocument()，不能无条件 `String()` ——
    // 对象会被转成 "[object Object]"，JSON.parse 失败后整份物模型被当成空文档，
    // 表现为「本体属性不在物模型中：xxx」这类假阳性（点位映射其实都是合法的）。
    const raw = row.document
    const document = raw === null || raw === undefined
      ? ''
      : typeof raw === 'string' ? raw : JSON.stringify(raw)
    documents.set(id, document)
  }
  return (id) => documents.get(id) ?? null
}

/**
 * 事务内 / 池上两种读端口的唯一分派点。
 *
 * 存在理由只有一条：`queriesIn(session, …)` 与 `queries(…)` 的参数表不同
 * （前者多一位会话），而**判据与投影必须完全一致**。包一层让调用点只写一次。
 */
function port(db: Pick<Db, 'queries' | 'queriesIn'>, session: OrmSession | null) {
  return <Row>(model: string, properties: readonly string[]) => (
    session === null
      ? db.queries<Row>(model, properties)
      : db.queriesIn<Row>(session, model, properties)
  )
}

interface Template {
  readonly profile: ComponentInstance['protocol'] | null | undefined
  readonly connectionId: string | null | undefined
  readonly prefix: string
  readonly label: string
  readonly modelId: string | null | undefined
  /**
   * 已解析好的能力文档（本体：模型文档 + 私有片段的合并结果）。
   *
   * 组件不给这个字段，仍走 `modelId → model(...)`：组件的能力**只**来自它自己的
   * 物模型，多一条旁路只会让「这个属性为什么能填」失去唯一解释。
   */
  readonly document?: string | null
  readonly owned: (key: string) => boolean
}

/**
 * 归一化后的协议校验入口；返回**调用方原有**的点位数组。
 *
 * 名字里的 `instantiate` 是历史名（Kotlin 同名函数会把模板点位复制成现场点位）。
 * 现在它只校验、不再生成点位 —— 调用点保持原样，避免把「保存装配」的判据顺序
 * 打散成多处。
 */
export function instantiateProtocols(
  kind: AssemblyKind,
  input: AssemblyConfiguration,
  components: readonly ComponentInstance[],
  drivers: readonly DriverDescriptor[],
  model: ModelLookup,
): PropertyConfiguration[] {
  // 产品只保存模板、没有现场连接，谈不上实例化；Kotlin 侧还会校验产品不得携带
  // 连接/点位，但 TS 现有写服务没有这条校验，这里不额外收紧，避免产品保存回归。
  if (kind === 'product') return input.properties

  const properties = [...input.properties]
  const componentPrefixes = components.map((component) => `${component.key}.${component.instanceKey}.`)
  // 私有属性与本体模型的属性同处一个无前缀命名空间，所以「有没有物模型」的判据
  // 必须看**合并后**的属性清单：否则「只定义了私有属性、没选本体模型」的设备会在这里
  // 报「请先为本体选择物模型」，而页面上明明刚定义完属性。
  const coreModelId = input.modelId === undefined || input.modelId === null ? '' : input.modelId
  instantiate(
    kind,
    input,
    {
      profile: input.protocol,
      connectionId: input.connectionId,
      prefix: '',
      label: '本体',
      modelId: coreModelId,
      // 只有私有属性、没选本体模型时也要能过校验：文档以私有片段为准，
      // 不让 `instantiate()` 撞「请先为本体选择物模型」。
      document: mergePrivate(
        coreModelId.length === 0 ? null : model(coreModelId),
        input.privateModel,
      ),
      owned: (key) => componentPrefixes.every((prefix) => !key.startsWith(prefix)),
    },
    properties,
    drivers,
    model,
  )
  for (const component of components) {
    const prefix = `${component.key}.${component.instanceKey}.`
    instantiate(
      kind,
      input,
      {
        profile: component.protocol,
        connectionId: component.connectionId,
        prefix,
        label: component.title || prefix,
        modelId: component.modelId,
        owned: (key) => key.startsWith(prefix),
      },
      properties,
      drivers,
      model,
    )
  }
  return properties
}

function instantiate(
  kind: AssemblyKind,
  input: AssemblyConfiguration,
  template: Template,
  properties: PropertyConfiguration[],
  drivers: readonly DriverDescriptor[],
  model: ModelLookup,
): void {
  const { profile, connectionId, label, modelId, document: document_, owned } = template
  if (kind === 'product' && connectionId !== null && connectionId !== undefined && connectionId !== '') {
    throw businessError(400, `产品${label}不能绑定现场连接`)
  }
  if (profile === null || profile === undefined) {
    if (hasText(connectionId)) throw businessError(400, `请先为${label}选择协议`)
    return
  }

  // 旧装配里的协议名可能是 `s7` / `siemens-s7`；合并后统一归一到
  // `siemens-s7-200smart` 再比较，否则存量组件在下次保存时会被判「不匹配」。
  const sameProtocol = (left: string, right: string): boolean =>
    normalizeProtocolName(left) === normalizeProtocolName(right)
  const driver = drivers.find(
    (item) => item.driverId === profile.driverId || sameProtocol(item.code, profile.protocolCode),
  )
  if (driver === undefined || !sameProtocol(driver.code, profile.protocolCode)) {
    throw businessError(400, `${label}协议驱动未安装或不匹配`)
  }
  const document = document_ ?? (modelId === null || modelId === undefined || modelId === ''
    ? null
    : model(modelId))
  if (document === null) throw businessError(400, `请先为${label}选择物模型`)

  const existing = properties.filter((item) => owned(item.key))
  if (!hasText(connectionId)) {
    if (input.enabled) throw businessError(400, `${label}尚未配置现场连接`)
    if (existing.length > 0) throw businessError(400, `请先绑定${label}现场连接`)
    return
  }
  const connection: ConnectionConfiguration | undefined = input.connections.find(
    (item) => item.id === connectionId,
  )
  if (connection === undefined) throw businessError(400, `${label}连接不在当前装配中`)
  if (
    !sameProtocol(connection.protocolCode, profile.protocolCode) ||
    !sameProtocol(connection.driverId, profile.driverId)
  ) {
    throw businessError(400, `连接与${label}的协议不一致`)
  }
  if (existing.some((item) => item.connectionId !== connectionId)) {
    throw businessError(400, `${label}点位必须使用已绑定的现场连接`)
  }
  // 到这里为止不再写点位：地址来自「接入」页，装配保存只负责确认协议与连接自洽。
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * 本体模型 + 私有片段的「合并文档」。
 *
 * 只用来回答「这台设备有没有物模型」。点位方向校验已经不在装配保存里做了
 * （地址来自设备接入页，装配计划编译时再按实际点位判读写方向），所以这里
 * 只需要保证合并后的文档里带 `properties` 段。
 *
 * 私有段覆盖同名键：与 `composeCoreSections()` 同一条语义（冲突由装配计划拦）。
 */
function mergePrivate(core: string | null, privateModel: string | null | undefined): string | null {
  if (typeof privateModel !== 'string' || privateModel.trim().length === 0) return core
  const properties = { ...sectionsOf(core).properties, ...sectionsOf(privateModel).properties }
  if (Object.keys(properties).length === 0) return core
  return JSON.stringify({ properties })
}
