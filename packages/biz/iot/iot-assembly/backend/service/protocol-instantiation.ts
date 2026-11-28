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
import type { Db } from '@zjarlin/grm-db/backend'
import { businessError } from '@zjarlin/system-api/backend'
import type {
  AssemblyConfiguration,
  ComponentInstance,
  ComponentProperty,
  ConnectionConfiguration,
  DriverDescriptor,
  PropertyConfiguration,
} from '../../shared/index.ts'

export type AssemblyKind = 'device' | 'product'

type ModelLookup = (modelId: string) => string | null

const MODEL = 'IotModelDocument'
const NODE = 'IotNode'

/** 预读物模型文档只需要谓词读端口；不给写入端口。 */
export type ModelLookupDb = Pick<Db, 'queries'>

/**
 * 按 Kotlin `models.get(connection, modelId).document` 的口径预读物模型文档：
 * 文档节点须未归档且对当前租户可见；缺失的 id 不进 map，由补点校验报错。
 * 与 `AssemblyViewService.view()` 读 models 的过滤条件一致（§⑨）。
 *
 * 旧实现是一条 `IotModelDocument JOIN IotNode`；`queries()` 只查单模型，
 * 所以拆成「文档表按 id 取」+「节点表按 id 取后在 JS 里判归档与租户」两次读。
 * 两次读都用 `oneOf` 批量判据，没有 N+1；归档/租户判据与旧 SQL 逐条等价。
 */
export async function loadModelLookup(
  db: ModelLookupDb,
  modelIds: readonly (string | null | undefined)[],
  tenantId: number | null,
): Promise<ModelLookup> {
  const ids = [...new Set(modelIds)].filter(
    (id): id is string => typeof id === 'string' && id.trim().length > 0,
  )
  const documents = new Map<string, string>()
  if (ids.length === 0) return (id) => documents.get(id) ?? null
  const [rows, nodes] = await Promise.all([
    db.queries<{ readonly id: unknown; readonly document: unknown }>(MODEL, ['id', 'document']).list({
      filters: [{ kind: 'oneOf', property: 'id', value: ids }],
    }),
    db.queries<{ readonly id: unknown; readonly archived: unknown; readonly tenantId: unknown }>(
      NODE, ['id', 'archived', 'tenantId'],
    ).list({ filters: [{ kind: 'oneOf', property: 'id', value: ids }] }),
  ])
  const visible = new Set(nodes
    .filter((node) => !node.archived
      && (node.tenantId === null || node.tenantId === undefined || String(node.tenantId) === String(tenantId)))
    .map((node) => String(node.id)))
  for (const row of rows) {
    const id = row.id === null || row.id === undefined ? null : String(row.id)
    if (id === null || !visible.has(id)) continue
    documents.set(id, row.document === null || row.document === undefined ? '' : String(row.document))
  }
  return (id) => documents.get(id) ?? null
}

interface Template {
  readonly profile: ComponentInstance['protocol'] | null | undefined
  readonly connectionId: string | null | undefined
  readonly prefix: string
  readonly label: string
  readonly modelId: string | null | undefined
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
  instantiate(
    kind,
    input,
    {
      profile: input.protocol,
      connectionId: input.connectionId,
      prefix: '',
      label: '本体',
      modelId: input.modelId,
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
  const { profile, connectionId, prefix, label, modelId, owned } = template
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
  const document = modelId === null || modelId === undefined || modelId === ''
    ? null
    : model(modelId)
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
