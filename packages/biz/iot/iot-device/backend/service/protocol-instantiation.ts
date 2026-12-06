/**
 * 把「本体协议」与「组件协议」模板实例化为设备上的点位绑定。
 *
 * 移植自 Kotlin `ComponentProtocols.kt` 的 `assemblyProtocols()` /
 * `instantiate()`：模型页只填协议模板（`config.protocol.properties`），
 * 接入页读的是现场点位（`config.properties`，落 `iot_interaction_binding`）。
 * 设备绑定连接后，这里把模板点位补进现场点位，地址/倍率/偏移才会在接入页出现。
 *
 * 与 Kotlin 的口径一致：
 * - 产品只保存模板，禁止携带连接与现场点位，也不补点；
 * - 本体键不带前缀，组件键带 `组件键.实例键.`；
 * - 已存在的点位保留身份与设备侧覆盖值，只补缺失的 key；
 * - 无 profile / 无连接时只校验、不补点。
 *
 * 与 Kotlin 的差异：物模型属性存在性与读写方向校验所需 document 由调用方
 * 通过 `model(id)` 回调按需读取（不额外缓存），解析失败时抛业务错误。
 */
import { dsl } from '@ts-grm/core'
import { bindId } from '@zjarlin/entity-model/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { textOf, type Db, type FieldFilter, type OrmSession } from '@zjarlin/grm-db/backend'
import type {
  AssemblyConfiguration,
  ComponentInstance,
  ComponentProperty,
  ConnectionConfiguration,
  DriverDescriptor,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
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
 * （见 `grm-db/backend/query.ts` 文件头）。本仓既有的处置是「先取主行，再按去重后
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

/** `AssemblyConfiguration` 归一化后的补点入口；返回带模板点位的新 properties 数组。 */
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
  // 私有属性与本体模型的属性同处一个无前缀命名空间，所以协议模板点名时必须看
  // **合并后**的属性清单：否则「只定义了私有属性、没选本体模型」的设备会在这里
  // 报「请先为本体选择物模型」，而页面上明明刚填完地址。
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
      // 只有私有属性、没选本体模型时也要能补点：文档以私有片段为准，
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
  const { profile, connectionId, prefix, label, modelId, document: document_, owned } = template
  if (kind === 'product' && connectionId !== null && connectionId !== undefined && connectionId !== '') {
    throw businessError(400, `产品${label}不能绑定现场连接`)
  }
  if (profile === null || profile === undefined) {
    if (hasText(connectionId)) throw businessError(400, `请先为${label}选择协议`)
    return
  }

  const driver = drivers.find((item) => item.driverId === profile.driverId)
  if (driver === undefined || driver.code !== profile.protocolCode) {
    throw businessError(400, `${label}协议驱动未安装或不匹配`)
  }
  const document = document_ ?? (modelId === null || modelId === undefined || modelId === ''
    ? null
    : model(modelId))
  if (document === null) throw businessError(400, `请先为${label}选择物模型`)
  const readable = new Set<string>()
  const writable = new Set<string>()
  const known = new Set<string>()
  const parsed = parseDocument(document)
  for (const [key, schema] of Object.entries(parsed)) {
    known.add(key)
    // 与 Kotlin `ThingModels.parse()` 同口径：只写属性不可读，只读属性不可写。
    // readOnly 只限制写、writeOnly 只限制读，不能反过来用。
    if (schema.writeOnly !== true) readable.add(key)
    if (schema.readOnly !== true) writable.add(key)
  }

  const keys = new Set<string>()
  for (const point of profile.properties ?? []) {
    if (keys.has(point.key)) throw businessError(400, `${label}点位映射重复：${point.key}`)
    keys.add(point.key)
    if (!known.has(point.key)) throw businessError(400, `${label}属性不在物模型中：${point.key}`)
    if (hasText(point.readAddress) && !readable.has(point.key)) {
      throw businessError(400, `该属性不支持读取：${label}.${point.key}`)
    }
    if (hasText(point.writeAddress) && !writable.has(point.key)) {
      throw businessError(400, `该属性不支持写入：${label}.${point.key}`)
    }
    if (!hasText(point.readAddress) && !hasText(point.writeAddress)) {
      throw businessError(400, `请填写点位地址：${label}.${point.key}`)
    }
    if (!Number.isFinite(point.scale) || !Number.isFinite(point.offset)) {
      throw businessError(400, `点位换算参数不合法：${label}.${point.key}`)
    }
  }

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
  if (connection.protocolCode !== profile.protocolCode || connection.driverId !== profile.driverId) {
    throw businessError(400, `连接与${label}的协议不一致`)
  }
  if (existing.some((item) => item.connectionId !== connectionId)) {
    throw businessError(400, `${label}点位必须使用已绑定的现场连接`)
  }
  for (const point of profile.properties ?? []) {
    const key = prefix + point.key
    if (properties.some((item) => item.key === key)) continue
    properties.push(buildProperty(point, key, connectionId!))
  }
}

/**
 * 组件模板点位 → 装配点位。
 *
 * 两个地址列都是可选字段：`exactOptionalPropertyTypes` 下「显式给 undefined」与
 * 「键缺席」不等价，所以按 `hasText()` 决定要不要放这个键。
 */
function buildProperty(point: ComponentProperty, key: string, connectionId: string): PropertyConfiguration {
  return {
    key,
    connectionId,
    ...(hasText(point.readAddress) ? { readAddress: point.readAddress } : {}),
    ...(hasText(point.writeAddress) ? { writeAddress: point.writeAddress } : {}),
    scale: point.scale,
    offset: point.offset,
    quadratic: 0,
  }
}

/** 只解析文档里 properties 段的读写方向；与 Kotlin `ThingModels.parse()` 的同名口径。 */
function parseDocument(document: string): Record<string, { readOnly?: boolean; writeOnly?: boolean }> {
  try {
    const value: unknown = JSON.parse(document)
    if (value === null || typeof value !== 'object') return {}
    const properties = (value as { properties?: unknown }).properties
    if (properties === null || typeof properties !== 'object' || Array.isArray(properties)) return {}
    return properties as Record<string, { readOnly?: boolean; writeOnly?: boolean }>
  } catch {
    return {}
  }
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * 本体模型 + 私有片段的「合并文档」。
 *
 * 为什么返回**文档文本**而不是直接返回属性表：`instantiate()` 还要区分
 * `readOnly` / `writeOnly` 与已知键，而这三件事都从 `parseDocument()` 那一段读；
 * 让它在同一份文本上判，就不会出现「属性在白名单里、方向却读不到」的错位。
 *
 * 私有段覆盖同名键：与 `composeCoreSections()` 同一条语义（冲突由装配计划拦）。
 */
function mergePrivate(core: string | null, privateModel: string | null | undefined): string | null {
  if (typeof privateModel !== 'string' || privateModel.trim().length === 0) return core
  const properties = { ...sectionsOf(core).properties, ...sectionsOf(privateModel).properties }
  if (Object.keys(properties).length === 0) return core
  return JSON.stringify({ properties })
}
