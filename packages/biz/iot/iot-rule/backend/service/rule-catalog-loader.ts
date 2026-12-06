/**
 * 为规则目录填充动态事实与作用对象（产品/设备图节点）。
 *
 * - 遥测事实由 `rule-fact-source-loader.ts` 从物模型/已观测点位读取；
 * - targets 的 id 用 `iot_node.id`（雪花图身份），properties 只列该节点挂载的事实码；
 * - device 的 parentId 走 `base_node_relation` 的 PRODUCT 边；
 * - 两路读取各自降级：失败只写 diagnostics，不让 `/catalog` 变成 500。
 */
import type { Db } from '@zjarlin/grm-db/backend'
import type { RuleCatalogTarget, RuleFactCatalog } from '../../shared/index.ts'
import type { RuleBindings, RuleSql } from '../sql.ts'
import { ruleFactCatalog } from './rule-catalog.ts'
import { loadThingModelFacts, type ThingModelFactSnapshot } from './rule-fact-source-loader.ts'

type CatalogDb = Pick<Db, 'connection' | 'query'>
type Row = Record<string, unknown>

export async function loadRuleFactCatalog(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null = null,
): Promise<RuleFactCatalog> {
  const base = ruleFactCatalog()
  const facts = await loadThingModelFacts(db, d, tenantId)
  let targets: RuleCatalogTarget[] = []
  let targetError: string | null = null
  try {
    targets = await loadTargets(db, d, tenantId, facts.propertiesByNode)
  } catch (error) {
    targetError = error instanceof Error ? error.message : String(error)
  }
  return withCatalog(base, facts, targets, targetError)
}

async function loadTargets(
  db: CatalogDb,
  d: RuleSql,
  tenantId: string | null,
  propertiesByNode: ReadonlyMap<string, readonly string[]>,
): Promise<RuleCatalogTarget[]> {
  const productBinding = d.bindings()
  const productType = productBinding.add('iot_product')
  const productTenant = tenantClause(productBinding, tenantId)
  const productRows = await db.query<Row>(
    `SELECT ${d.idColumn('n.id', 'id')}, `
    + `COALESCE(p.name, p.product_key, ${d.idColumn('p.id')}) AS name `
    + `FROM iot_node n `
    + `JOIN iot_product p ON p.id = n.source_id AND p.deleted = 0 `
    + `WHERE n.source_type = ${productType} AND n.archived = FALSE `
    + `AND ${productTenant('n')} `
    + `ORDER BY p.name LIMIT 500`,
    productBinding.bindings,
  )

  const deviceBinding = d.bindings()
  const deviceType = deviceBinding.add('iot_device')
  const deviceTenant = tenantClause(deviceBinding, tenantId)
  const deviceRows = await db.query<Row>(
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
  )

  const products: RuleCatalogTarget[] = productRows.rows.map((row) => {
    const id = String(row.id ?? '')
    return { id, type: 'product', name: nullableText(row.name) ?? id, properties: [...(propertiesByNode.get(id) ?? [])] }
  })
  const devices: RuleCatalogTarget[] = deviceRows.rows.map((row) => {
    const id = String(row.id ?? '')
    const parentId = nullableText(row.parent_id)
    return {
      id,
      type: 'device',
      name: nullableText(row.name) ?? id,
      ...(parentId === null ? {} : { parentId }),
      properties: [...(propertiesByNode.get(id) ?? [])],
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
  return {
    ...base,
    facts: [...base.facts, ...facts.facts],
    targets: [...targets],
    diagnostics: {
      ...diagnostics,
      providerCount: diagnostics.providers.length,
      providerFactCount: facts.facts.length,
      targetCount: targets.length,
      providers: diagnostics.providers.map((provider) => {
        if (provider.domain === 'thing-model-telemetry') {
          return {
            ...provider,
            factCount: facts.facts.length,
            details: {
              ...provider.details,
              definedPropertyCount: facts.definedPropertyCount,
              observedIdentifierCount: facts.observedIdentifierCount,
            },
            ...(facts.error === null ? {} : { error: facts.error }),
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
