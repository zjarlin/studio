import { namedResultOf } from '@zjarlin/tgm-ext/backend'
/**
 * 为规则目录填充动态事实与作用对象（产品/设备图节点）。
 *
 * - 遥测事实由 `rule-fact-source-loader.ts` 从物模型/已观测点位读取；
 * - 装配私有能力声明的属性与事件在首次采样前就进入目录，设备可按它们建规则；
 * - 已观测事件补齐物模型未声明的事件键，并按发生节点挂回事件事实；
 * - targets 的 id 用 `iot_node.id`（雪花图身份），properties 只列该节点挂载的事实码；
 * - device 的 parentId 走 `base_node_relation` 的 PRODUCT 边；
 * - 各来源独立降级：失败只写 diagnostics，不让 `/catalog` 变成 500。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'
import type { RuleCatalogTarget, RuleControlCandidate, RuleFactCatalog, RuleTemplateVariableDefinition } from '../../shared/index.ts'
import type { RuleBindings, RuleSql } from '../rule-sql.ts'
import { eventFactsOf, ruleFactCatalog } from './rule-catalog.ts'
import { loadThingModelFacts, type ThingModelFactSnapshot } from './rule-fact-source-loader.ts'

type CatalogDb = Pick<Db, 'connection' | 'query' | 'client'>
type Row = Record<string, unknown>

export async function loadRuleFactCatalog(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null = null,
): Promise<RuleFactCatalog> {
  const base = ruleFactCatalog()
  const facts = await loadThingModelFacts(db, d, tenantId)
  // 已观测事件可能来自旧版本模型或私有能力：即便当前物模型文档里没有声明，
  // 事件行本身证明这个键存在。为它补一条“事件是否发生”的事实，避免规则编辑器
  // 在历史事件上出现“能写但目录不认识”的分叉。
  //
  // 必须先于 `loadTargets()` 合并：作用对象的 properties 是前端按设备收窄事实的
  // 唯一依据，后补的节点能力不会回填到已经建好的 targets 里。
  let observedEvents: ReadonlyMap<string, readonly string[]> = new Map()
  let observedEventError: string | null = null
  try {
    observedEvents = await loadObservedEventDefinitions(db, d, tenantId)
  } catch (error) {
    // 事件表尚未迁移或权限不足时，物模型里已声明的事件事实仍然可用；
    // 但失败不能静默，否则“历史事件补齐”整段消失也看不出原因。
    observedEventError = error instanceof Error ? error.message : String(error)
  }
  const observedKeys = new Set<string>()
  const eventDefinitions = new Map(facts.eventDefinitions)
  for (const keys of observedEvents.values()) {
    for (const key of keys) {
      observedKeys.add(key)
      if (!eventDefinitions.has(key)) eventDefinitions.set(key, { key, name: key, dataSchema: null })
    }
  }
  // 历史事件也要挂回真正发生过它的设备节点：否则选中该设备后，前端按
  // `targets[].properties` 收窄会把这条事件藏掉，规则只能对全部设备生效。
  const propertiesByNode = new Map(
    [...facts.propertiesByNode].map(([nodeId, codes]) => [nodeId, [...codes]] as const),
  )
  for (const [nodeId, keys] of observedEvents) {
    const codes = new Set(propertiesByNode.get(nodeId) ?? [])
    for (const key of keys) {
      const definition = eventDefinitions.get(key)
      if (definition === undefined) continue
      for (const eventFact of eventFactsOf([definition])) codes.add(eventFact.code)
    }
    propertiesByNode.set(nodeId, [...codes])
  }
  const withObserved = {
    ...facts,
    facts: [...facts.facts, ...eventFactsOf([...eventDefinitions.values()])
      .filter((item) => !facts.facts.some((existing) => existing.code === item.code))],
    eventDefinitions,
    propertiesByNode,
    observedEventCount: observedKeys.size,
    observedEventError,
  }
  let targets: RuleCatalogTarget[] = []
  let targetError: string | null = null
  try {
    targets = await loadTargets(db, d, tenantId, withObserved.propertiesByNode, withObserved.controlsByNode)
  } catch (error) {
    targetError = error instanceof Error ? error.message : String(error)
  }
  return withCatalog(base, withObserved, targets, targetError)
}

/**
 * 已观测事件键，按设备节点归并。
 *
 * 不拉整条事件流，只取发生过的 `(节点, 事件键)` 组合；目录只需要知道某个节点
 * 曾出现过哪些事件，避免历史事件越多、目录查询越慢。
 */
async function loadObservedEventDefinitions(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const b = d.bindings()
  const tenant = tenantClause(b, tenantId)
  const { rows } = namedResultOf<Row>(await db.client().rawSql(
    `SELECT DISTINCT ${d.idColumn('e.device_node_id', 'device_node_id')}, `
    + `e.interaction_key AS interaction_key FROM iot_observed_event e `
    + `JOIN iot_node n ON n.id = e.device_node_id `
    + `WHERE ${tenant('n')} ORDER BY e.interaction_key LIMIT 500`,
    b.bindings,
  ))
  const byNode = new Map<string, string[]>()
  for (const row of rows) {
    const nodeId = nullableText(row.device_node_id)
    const key = nullableText(row.interaction_key)
    if (nodeId === null || key === null || key.trim() === '') continue
    const keys = byNode.get(nodeId)
    if (keys === undefined) byNode.set(nodeId, [key])
    else if (!keys.includes(key)) keys.push(key)
  }
  return byNode
}

async function loadTargets(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null,
  propertiesByNode: ReadonlyMap<string, readonly string[]>,
  controlsByNode: ReadonlyMap<string, { properties: readonly RuleControlCandidate[]; actions: readonly RuleControlCandidate[] }>,
): Promise<RuleCatalogTarget[]> {
  const productBinding = d.bindings()
  const productType = productBinding.add('iot_product')
  const productTenant = tenantClause(productBinding, tenantId)
  const productRows = namedResultOf<Row>(await db.client().rawSql(
    `SELECT ${d.idColumn('n.id', 'id')}, `
    + `COALESCE(p.name, p.product_key, ${d.idColumn('p.id')}) AS name `
    + `FROM iot_node n `
    + `JOIN iot_product p ON p.id = n.source_id AND p.deleted = 0 `
    + `WHERE n.source_type = ${productType} AND n.archived = FALSE `
    + `AND ${productTenant('n')} `
    + `ORDER BY p.name LIMIT 500`,
    productBinding.bindings,
  ))

  const deviceBinding = d.bindings()
  const deviceType = deviceBinding.add('iot_device')
  const deviceTenant = tenantClause(deviceBinding, tenantId)
  const deviceRows = namedResultOf<Row>(await db.client().rawSql(
    `SELECT ${d.idColumn('n.id', 'id')}, `
    + `COALESCE(d.name, d.device_key, ${d.idColumn('d.id')}) AS name, `
    + `${d.idColumn('pn.id', 'parent_id')} `
    + `FROM iot_node n `
    + `JOIN iot_device d ON d.id = n.source_id AND d.deleted = 0 `
    + `LEFT JOIN base_node_relation r ON r.from_node_id = n.id AND r.relation = 'PRODUCT' `
    + `LEFT JOIN iot_node pn ON pn.id = r.to_node_id `
    + `WHERE n.source_type = ${deviceType} AND n.archived = FALSE `
    + `AND ${deviceTenant('n')} `
    + `ORDER BY d.name LIMIT 2000`,
    deviceBinding.bindings,
  ))

  const products: RuleCatalogTarget[] = productRows.rows.map((row) => {
    const id = String(row.id ?? '')
    return { id, type: 'product', name: nullableText(row.name) ?? id, properties: [...(propertiesByNode.get(id) ?? [])] }
  })
  const devices: RuleCatalogTarget[] = deviceRows.rows.map((row) => {
    const id = String(row.id ?? '')
    const parentId = nullableText(row.parent_id)
    const controls = controlsByNode.get(id)
    return {
      id,
      type: 'device',
      name: nullableText(row.name) ?? id,
      ...(parentId === null ? {} : { parentId }),
      properties: [...(propertiesByNode.get(id) ?? [])],
      ...(controls && controls.properties.length > 0 ? { controlProperties: controls.properties } : {}),
      ...(controls && controls.actions.length > 0 ? { controlActions: controls.actions } : {}),
    }
  })
  return [...products, ...devices]
}

/** 与 JVM `tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?` 等价，且 SQLite 可用。 */
function tenantClause(b: RuleBindings, tenantId: string | null): (alias: string) => string {
  if (tenantId === null) return (alias) => `${alias}.tenant_id IS NULL`
  if (!/^\d+$/.test(tenantId)) return () => '1 = 0'
  const placeholder = b.add(tenantId)
  return (alias) => `(${alias}.tenant_id IS NULL OR CAST(${alias}.tenant_id AS TEXT) = ${placeholder})`
}

function withCatalog(
  base: RuleFactCatalog,
  facts: ThingModelFactSnapshot,
  targets: readonly RuleCatalogTarget[],
  targetError: string | null,
): RuleFactCatalog {
  const diagnostics = base.diagnostics!
  const allFacts = [...base.facts, ...facts.facts]
  // 模板变量的静态清单只有身份/统计变量，遥测与事件事实此前只在 facts 里，
  // 导致消息模板的「可用变量」看不到真正能用的动态字段。这里把目录里的事实码
  // 并进清单：renderTemplate 的 values 本来就是 result.facts 全量展开，两边口径一致。
  const factVariables: RuleTemplateVariableDefinition[] = []
  const seen = new Set<string>()
  for (const fact of allFacts) {
    if (fact.code === '' || seen.has(fact.code)) continue
    seen.add(fact.code)
    factVariables.push({
      code: fact.code,
      label: fact.name,
      description: `${fact.description}${fact.unit === undefined ? '' : `（${fact.unit}）`}`,
      scope: 'CONTEXT',
      group: 'FACT',
    })
  }
  return {
    ...base,
    facts: allFacts,
    targets: [...targets],
    templateVariables: [...(base.templateVariables ?? []), ...factVariables],
    diagnostics: {
      ...diagnostics,
      providerCount: diagnostics.providers.length,
      providerFactCount: facts.facts.filter((fact) => fact.sourceType !== 'ENTITY_PROPERTY').length,
      targetCount: targets.length,
      providers: diagnostics.providers.map((provider) => {
        if (provider.domain === 'thing-model-telemetry') {
          return {
            ...provider,
            factCount: facts.facts.filter((fact) => fact.sourceType === 'TELEMETRY').length,
            details: {
              ...provider.details,
              definedPropertyCount: facts.definedPropertyCount,
              observedIdentifierCount: facts.observedIdentifierCount,
              privatePropertyCount: facts.privatePropertyCount ?? 0,
              privateAssemblyCount: facts.privateAssemblyCount ?? 0,
            },
            ...composeProviderError(facts.error, facts.privateModelError ?? null),
          }
        }
        if (provider.domain === 'observed-event') {
          const eventFacts = facts.facts.filter((fact) => fact.sourceType === 'EVENT')
          return {
            ...provider,
            factCount: eventFacts.length,
            details: {
              ...provider.details,
              definedEventCount: facts.definedEventCount,
              privateEventCount: facts.privateEventCount ?? 0,
              observedEventKeyCount: facts.observedEventCount ?? 0,
            },
            ...composeProviderError(facts.observedEventError ?? null, facts.privateModelError ?? null),
          }
        }
        if (provider.domain === 'asset-graph') {
          return {
            ...provider,
            targetCount: targets.length,
            sourceCount: targets.filter((target) => target.type === 'product').length,
            details: {
              ...provider.details,
              deviceCount: targets.filter((target) => target.type === 'device').length,
            },
            ...(targetError === null ? {} : { error: targetError }),
          }
        }
        return provider
      }),
    },
  }
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/**
 * 同一 provider 可能有两段独立降级的读取，错误要合并在一个 `error` 字段里。
 *
 * 两段都失败时只保留第一条会让另一个来源的故障从 `/catalog` 上消失；这里按
 * 发生顺序用「；」连接，两段都成功则不添加错误字段（保持原响应形状）。
 */
function composeProviderError(
  first: string | null,
  second: string | null,
): { readonly error?: string } {
  const errors = [first, second].filter((item): item is string => item !== null && item !== '')
  return errors.length === 0 ? {} : { error: errors.join('；') }
}
