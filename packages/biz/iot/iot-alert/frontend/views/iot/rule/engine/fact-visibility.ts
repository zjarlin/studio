/**
 * 触发条件下拉的事实可见性规则。
 *
 * 「作用产品/设备」决定规则作用范围，事实字段决定判断条件，两者不是同一件事：
 * - 未选作用对象（对全部设备生效）时，身份字段用于按编码/名称/产品编号批量筛选；
 * - 选了具体对象后身份已经锁定，不再把身份字段当条件；
 * - 设备来源只显示设备本体与设备遥测，所属产品名/分类属于产品维度，不混入；
 * - 产品来源只保留产品本体与可聚合遥测，不混入设备身份字段；
 * - 遥测属性与事件事实按所选节点挂载的 properties 收窄。
 */
import type {
  RuleCatalogTarget,
  RuleFactDefinition,
  RuleFactSourceDefinition,
  RuleScopeTargetSelection,
} from '../../../../../shared/index.ts'

const IDENTITY_FACT_CODES = new Set(['device.code', 'device.name', 'device.productId'])
/** 这两条从 PRODUCT 边读，是产品维度信息；设备来源的下拉里不展示。 */
const PRODUCT_FACT_CODES = new Set(['device.product.name', 'device.product.category'])
const TELEMETRY_PREFIX = 'device.telemetry.'
const EVENT_PREFIXES = ['device.event.', 'device.eventMeta.'] as const

export interface FactVisibilityInput {
  readonly facts: readonly RuleFactDefinition[]
  readonly sources: readonly RuleFactSourceDefinition[]
  readonly currentSource: string
  readonly catalogTargets: readonly RuleCatalogTarget[]
  readonly selectedTargets: RuleScopeTargetSelection | null
}

export function visibleFacts(input: FactVisibilityInput): RuleFactDefinition[] {
  const source = input.sources.find((item) => item.code === input.currentSource)
  const selectedIds = [
    ...(input.selectedTargets?.productIds ?? []),
    ...(input.selectedTargets?.deviceIds ?? []),
  ]
  const allowedCodes = selectedIds.length === 0
    ? null
    : new Set(input.catalogTargets
      .filter((target) => selectedIds.includes(target.id))
      .flatMap((target) => target.properties))

  return input.facts.filter((fact) => {
    if (fact.rootFact !== source?.code && fact.rootFact !== source?.itemFactType) return false
    if (IDENTITY_FACT_CODES.has(fact.code)) {
      if (source?.code === 'product') return false
      if (selectedIds.length > 0) return false
    }
    if (PRODUCT_FACT_CODES.has(fact.code) && source?.code === 'device') return false
    if ((fact.sourceType === 'TELEMETRY' || fact.sourceType === 'EVENT')
      && allowedCodes !== null && !allowedCodes.has(fact.code)) return false
    return true
  })
}

/** 同名遥测属性或事件字段（不同模型/组件实例）带 identifier 后缀，避免下拉重名。 */
export function factLabel(fact: RuleFactDefinition): string {
  const prefix = fact.sourceType === 'TELEMETRY'
    ? TELEMETRY_PREFIX
    : fact.sourceType === 'EVENT'
      ? EVENT_PREFIXES.find((candidate) => fact.code.startsWith(candidate)) ?? null
      : null
  if (prefix === null || !fact.code.startsWith(prefix)) return fact.name
  const identifier = fact.code.slice(prefix.length)
  return identifier === fact.name ? fact.name : `${fact.name}（${identifier}）`
}
