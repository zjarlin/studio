/**
 * 产品/设备的有效物模型：`GET /iot/{device,product}/assembly/effective-model`。
 *
 * 逐条复刻 Kotlin `EffectiveModelService.document()` + `ThingModels.compose()`：
 *
 * - 先走 `AssemblyViewService.view()`，复用它对资产存在性、图节点与租户的校验；
 * - 本体模型（`configuration.modelId`）的能力键保持原样；
 * - 私有能力（`configuration.privateModel`）同样不加前缀，紧接在本体之后；
 * - 每个组件实例的能力键加 `组件键.实例键.` 前缀；
 * - 输出 WoT Thing Model 文档：`@context` / `@type` / `title` 加
 *   `properties` / `actions` / `events` 三段，段内键是能力标识、值是原始 schema。
 *
 * 产品自身没有第二份字段，所以「成套清单的并集」就是它的完整物模型；空装配
 * （没有本体模型也没有组件）返回只有标题的空文档，与 Kotlin 的短路分支一致。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type FieldFilter } from '@zjarlin/tgm-ext/backend'
import type { ModelDocument } from '../../shared/assembly.ts'
import { AssemblyViewService } from './assembly-view-service.ts'

/**
 * 本域只需要谓词读端口。
 *
 * 收窄成 `Pick<Db, 'queries'>` 而不是整个 `Db`：写端口（`writes()` / `save*`）与
 * 装配入口（`registerModels()` / `useDriver()`）出现在签名上就会有人「顺手」在
 * 读服务里写库 —— 这个服务只读 `iot_device` / `iot_product` 的 `name` 一列。
 */
export type EffectiveModelDbConnection = Pick<Db, 'queries'>

/** 从模型文档里抽出的一段能力定义。 */
interface Affordance {
  readonly section: SectionName
  readonly key: string
  readonly schema: Readonly<Record<string, unknown>>
}

type SectionName = 'properties' | 'actions' | 'events'

/** 顺序与 Kotlin `InteractionKind.entries` 一致。 */
const SECTIONS = [
  ['PROPERTY', 'properties'],
  ['ACTION', 'actions'],
  ['EVENT', 'events'],
] as const

@Single()
export class EffectiveModelService {
  private readonly db: EffectiveModelDbConnection

  constructor(
    @inject(GRM_DB) connection: Db,
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
  ) {
    this.db = connection
  }

  /**
   * `tenantId` 为 `visit-tenant-id`（缺省时由登录主体租户补齐）。资产不属于当前
   * 租户时由 `views.view()` 抛 403，与装配页其它端点同一口径。
   */
  async document(kind: 'device' | 'product', id: string, tenantId: string | null): Promise<string> {
    const view = await this.views.view(kind, id, tenantId)
    const title = await this.titleOf(kind, id)
    const documents = new Map<string, ModelDocument>(
      view.models.map((model) => [model.id, model]),
    )

    const affordances: Affordance[] = []
    // `modelId` 在契约上是 `string | null`（Jackson 恒出键，无模型时给 null），
    // 所以这里两个空值都要挡：只挡 `undefined` 会让 null 流进 `documents.get`。
    const coreId = view.configuration.modelId
    if (coreId !== undefined && coreId !== null) {
      const core = documents.get(coreId)
      if (core !== undefined) affordances.push(...affordancesOf(core.document))
    }
    // 私有能力：与本体模型的字段同处一个无前缀命名空间，所以这里不加前缀、
    // 直接接在本体那批之后。顺序（本体在前、私有在后）决定同键时谁生效 ——
    // 与 `shared/private-model.ts` 的 `composeCoreSections()` 一致。
    const privateModel = view.configuration.privateModel
    if (privateModel !== undefined && privateModel !== null) {
      affordances.push(...affordancesOf(privateModel))
    }
    for (const component of view.configuration.components) {
      const model = documents.get(component.modelId)
      if (model === undefined) continue
      const prefix = `${component.key}.${component.instanceKey}.`
      affordances.push(...affordancesOf(model.document).map((item) => ({
        ...item,
        key: `${prefix}${item.key}`,
      })))
    }

    const result: Record<string, unknown> = {
      '@context': 'https://www.w3.org/2022/wot/td/v1.1',
      '@type': 'tm:ThingModel',
      title,
    }
    for (const [, section] of SECTIONS) {
      const entries = affordances.filter((item) => item.section === section)
      if (entries.length === 0) continue
      const definitions: Record<string, unknown> = {}
      for (const entry of entries) definitions[entry.key] = entry.schema
      result[section] = definitions
    }
    return JSON.stringify(result)
  }

  /**
   * Kotlin 从 `iot_device` / `iot_product` 直接取 `name`；装配视图已校验归属。
   *
   * 走 `db.queries()` 而不是 TypeORM 形状的 `repoOf(...).createQueryBuilder()`：
   * 主键比较不需要手写 `CAST(... AS TEXT)` —— 描述符把 `id` 声明成 `bigint`，
   * 端口投影时自动 cast（见 `tgm-ext/backend/text.ts`），而条件侧按 `pg` 的
   * 「参数不带类型 OID、按上下文推定」传字符串即可。
   */
  private async titleOf(kind: 'device' | 'product', id: string): Promise<string> {
    const model = kind === 'device' ? 'IotDevice' : 'IotProduct'
    const filters: readonly FieldFilter[] = [{ kind: 'equals', property: 'id', value: id }]
    const rows = await this.db.queries<{ readonly name?: unknown }>(model, ['name']).list({ filters })
    const name = rows[0]?.name
    return name === null || name === undefined ? '' : String(name)
  }
}

/** 解析一份模型文档的三段能力；坏文档按空处理，不让整个装配页 500。 */
function affordancesOf(document: string): readonly Affordance[] {
  if (document.trim().length === 0) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(document)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const root = parsed as Record<string, unknown>
  const result: Affordance[] = []
  for (const [, section] of SECTIONS) {
    const definitions = root[section]
    if (definitions === null || typeof definitions !== 'object' || Array.isArray(definitions)) continue
    for (const [key, schema] of Object.entries(definitions as Record<string, unknown>)) {
      if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) continue
      result.push({ section, key, schema: schema as Record<string, unknown> })
    }
  }
  return result
}
