import type { JsonElement } from '@generated/openapi/models'

export type MetadataDisplayScope = 'model' | 'dto'

export interface MetadataDisplayTextContext {
  tableId: string
  revision: string
  targetColumnKey: 'value'
  rowIdentityKey: 'targetKey'
  operations: ['translate']
  columns: Array<{ key: string; label: string; kind: 'scalar'; agentEditable: boolean }>
  rows: Array<{ rowKey: string; values: { targetKey: string; context: string; value: string } }>
}

export interface MetadataDisplayTextPatchResult {
  tableId: string
  revision: string
  patches: Array<{
    rowKey: string
    columnKey: string
    expectedValue: string | null
    edits: Array<{ path: null; match: string; replacement: string }>
  }>
  questions?: string[]
}

export function createMetadataDisplayTextContext(scope: MetadataDisplayScope, draft: JsonElement): MetadataDisplayTextContext {
  const clone = cloneJson(draft)
  const targets = collectTargets(scope, clone)
  const rows = targets.map(({ key, context, value }) => ({ rowKey: key, values: { targetKey: key, context, value } }))
  const identity = scope === 'model' ? String(record(clone).modelCode ?? 'draft') : String(record(clone).dtoCode ?? 'draft')
  const tableId = `metadata.display-text:${scope}:${identity}`
  const revision = JSON.stringify(rows)
  return {
    tableId,
    revision,
    targetColumnKey: 'value',
    rowIdentityKey: 'targetKey',
    operations: ['translate'],
    columns: [
      { key: 'targetKey', label: '目标', kind: 'scalar', agentEditable: false },
      { key: 'context', label: '语义上下文', kind: 'scalar', agentEditable: false },
      { key: 'value', label: '展示文本', kind: 'scalar', agentEditable: true },
    ],
    rows,
  }
}

export function applyMetadataDisplayTextPatches(
  scope: MetadataDisplayScope,
  draft: JsonElement,
  result: MetadataDisplayTextPatchResult,
): { draft: Record<string, unknown>; applied: number; conflicts: string[] } {
  const next = cloneJson(draft)
  const context = createMetadataDisplayTextContext(scope, next)
  const targets = new Map(collectTargets(scope, next).map((target) => [target.key, target]))
  const conflicts: string[] = []
  let applied = 0
  if (result.tableId !== context.tableId) return { draft: record(next), applied, conflicts: ['表格身份已变化'] }
  if (result.revision !== context.revision) return { draft: record(next), applied, conflicts: ['表格版本已变化'] }
  for (const patch of result.patches ?? []) {
    const target = targets.get(patch.rowKey)
    if (!target || patch.columnKey !== 'value' || patch.expectedValue !== target.value) {
      conflicts.push(patch.rowKey)
      continue
    }
    let value = target.value
    for (const edit of patch.edits ?? []) {
      if (edit.path !== null || !value.includes(edit.match)) {
        conflicts.push(patch.rowKey)
        value = target.value
        break
      }
      value = value.split(edit.match).join(edit.replacement)
    }
    if (value !== target.value) {
      target.replace(value)
      applied += 1
    }
  }
  return { draft: record(next), applied, conflicts }
}

interface DisplayTarget {
  key: string
  context: string
  value: string
  replace: (value: string) => void
}

function collectTargets(scope: MetadataDisplayScope, draft: JsonElement): DisplayTarget[] {
  const root = record(draft)
  const targets: DisplayTarget[] = []
  if (scope === 'model') {
    add(targets, ['model', 'name'], `模型 ${String(root.modelCode ?? '')} 的展示名称`, root, 'name')
    add(targets, ['model', 'remark'], `模型 ${String(root.modelCode ?? '')} 的说明`, root, 'remark')
    collectArray(targets, root.fields, 'field', 'fieldCode', ['label', 'remark'], '模型字段')
    collectArray(targets, root.queries, 'query', 'queryCode', ['label'], '模型查询')
    collectArray(targets, root.relations, 'relation', 'relationCode', ['label'], '模型关联')
    collectPropertyGroup(targets, record(root.entityConfig).inheritedProperties, 'inherited-property', 'name', ['description'], '继承属性')
    collectPropertyGroup(targets, record(root.entityConfig).formulaProperties, 'formula-property', 'propertyCode', ['label', 'description'], '计算属性')
    collectPropertyGroup(targets, record(root.entityConfig).transientProperties, 'transient-property', 'propertyCode', ['label', 'description'], '瞬态属性')
    collectRoute(targets, record(root.routeConfig), '模型路由')
  } else {
    add(targets, ['dto', 'name'], `DTO ${String(root.dtoCode ?? '')} 的展示名称`, root, 'name')
    add(targets, ['dto', 'description'], `DTO ${String(root.dtoCode ?? '')} 的说明`, root, 'description')
    collectArray(targets, root.fields, 'dto-field', 'name', ['description'], 'DTO 字段')
    collectSchemas(targets, root.fields, 'DTO 字段')
  }
  return targets
}

function collectArray(targets: DisplayTarget[], value: unknown, type: string, identityKey: string, fields: string[], label: string): void {
  if (!Array.isArray(value)) return
  value.forEach((item, index) => {
    const object = record(item)
    const identity = String(object[identityKey] ?? index)
    fields.forEach((field) => add(targets, [type, identity, field], `${label} ${identity} 的${field === 'remark' || field === 'description' ? '说明' : '展示名称'}`, object, field))
  })
}

function collectPropertyGroup(targets: DisplayTarget[], value: unknown, type: string, identityKey: string, fields: string[], label: string): void {
  collectArray(targets, value, type, identityKey, fields, label)
}

function collectRoute(targets: DisplayTarget[], route: Record<string, unknown>, label: string): void {
  add(targets, ['route', 'description'], `${label}的说明`, route, 'description')
  collectArray(targets, route.customOperations, 'operation', 'operationCode', ['name', 'description'], `${label}自定义操作`)
  collectArray(targets, route.queryFields, 'query-field', 'parameterName', ['description'], `${label}查询参数`)
  collectSchemas(targets, route.customOperations, label)
}

function collectSchemas(targets: DisplayTarget[], value: unknown, label: string): void {
  if (Array.isArray(value)) value.forEach((item, index) => walkSchema(targets, record(item).schema ?? item, `${label} ${index}`, [`schema`, String(index)]))
  else walkSchema(targets, value, label, ['schema'])
}

function walkSchema(targets: DisplayTarget[], value: unknown, context: string, path: string[]): void {
  const schema = record(value)
  add(targets, [...path, 'description'], `${context} Schema 的说明`, schema, 'description')
  Object.entries(record(schema.properties)).forEach(([name, child]) => walkSchema(targets, child, `${context} 属性 ${name}`, [...path, 'properties', name]))
  if (schema.items) walkSchema(targets, schema.items, `${context} 数组项`, [...path, 'items'])
  if (Array.isArray(schema.oneOf)) schema.oneOf.forEach((child, index) => walkSchema(targets, child, `${context} 候选 ${index + 1}`, [...path, 'oneOf', String(index)]))
}

function add(targets: DisplayTarget[], keyParts: string[], context: string, object: Record<string, unknown>, property: string): void {
  const value = object[property]
  if (typeof value !== 'string' || (!value && !(property in object)) || (value && !needsTranslation(value))) return
  targets.push({ key: keyParts.join('/'), context, value, replace: (next) => { object[property] = next } })
}

function needsTranslation(value: string): boolean {
  const technical = new Set(['api', 'id', 'url', 'http', 'https', 'json', 'kotlin', 'dto', 'sql', 'sse', 'websocket'])
  return (value.match(/[A-Za-z][A-Za-z0-9.+#-]*/g) ?? []).some((term) => !technical.has(term.toLowerCase()))
}

function cloneJson(value: JsonElement): JsonElement { return structuredClone(value) }
function record(value: unknown): Record<string, any> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {} }
