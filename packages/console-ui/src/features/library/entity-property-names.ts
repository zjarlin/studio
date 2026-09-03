import type { ModelCommand } from '@generated/openapi/models'
import { EntityConfigCommandBaseMode as BaseModes } from '@generated/openapi/models'

export interface ModelProperty {
  code: string
  label: string
  kotlinType: string
  required: boolean
}

const BASE_PROPERTIES: Record<string, ModelProperty> = {
  id: property('id', 'Long', true),
  createTime: property('createTime', 'LocalDateTime', true),
  updateTime: property('updateTime', 'LocalDateTime'),
  updater: property('updater', 'AuditPrincipal'),
  creator: property('creator', 'AuditPrincipal'),
  tenantId: property('tenantId', 'Long'),
  namespace: property('namespace', 'String'),
  nodeType: property('nodeType', 'String', true),
  name: property('name', 'String'),
  description: property('description', 'String'),
  remark: property('remark', 'String'),
  sort: property('sort', 'Int'),
  status: property('status', 'Int', true),
  deleted: property('deleted', 'Int', true),
  deletedTime: property('deletedTime', 'LocalDateTime'),
  treeLevel: property('treeLevel', 'Int'),
  version: property('version', 'Int', true),
}

const BASE_MODEL_PROPERTIES: Record<string, readonly string[]> = {
  BASE_ENTITY: ['id', 'createTime', 'updateTime', 'updater', 'creator'],
  SNOWFLAKE_ID: ['id'],
  CREATE_TIME: ['createTime'],
  UPDATE_TIME: ['updateTime'],
  AUDIT: ['updater', 'creator'],
  TENANT: ['tenantId'],
  NAMESPACE: ['namespace'],
  NODE: ['id', 'name', 'namespace', 'nodeType'],
  NAMED: ['name'],
  DESCRIPTION: ['description'],
  REMARK: ['remark'],
  SORT: ['sort'],
  STATUS: ['status'],
  DELETED: ['deleted'],
  DELETED_TIME: ['deletedTime'],
  TREE_LEVEL: ['treeLevel'],
  VERSION: ['version'],
}

export function modelProperties(model: ModelCommand, models: ModelCommand[] = []): ModelProperty[] {
  const properties = new Map<string, ModelProperty>()
  const modelsByCode = new Map(models.map((candidate) => [candidate.modelCode, candidate]))
  const visited = new Set<string>()

  function append(source: ModelCommand): void {
    if (visited.has(source.modelCode)) return
    visited.add(source.modelCode)
    const parentCode = source.entityConfig?.inheritanceSubtype?.parentModelCode
    const parent = parentCode ? modelsByCode.get(parentCode) : undefined
    if (parent) append(parent)

    const config = source.entityConfig
    const baseModels = config?.baseMode === BaseModes.INHERITED
      ? []
      : (config?.baseModels?.length ? config.baseModels : ['BASE_ENTITY'])
    baseModels
      .flatMap((baseModel) => BASE_MODEL_PROPERTIES[baseModel] ?? [])
      .forEach((name) => {
        const baseProperty = BASE_PROPERTIES[name]
        if (baseProperty) properties.set(name, baseProperty)
      })
    config?.inheritedProperties?.forEach((item) => properties.set(item.name, {
      code: item.name,
      label: item.description || item.name,
      kotlinType: item.kotlinType,
      required: item.required ?? false,
    }))
    source.fields?.forEach((field) => properties.set(field.fieldCode, {
      code: field.fieldCode,
      label: field.label || field.fieldCode,
      kotlinType: field.kotlinType,
      required: field.required ?? false,
    }))
    config?.formulaProperties?.forEach((item) => properties.set(item.propertyCode, {
      code: item.propertyCode,
      label: `${item.label || item.propertyCode}（计算）`,
      kotlinType: item.kotlinType,
      required: !(item.nullable ?? false),
    }))
    config?.transientProperties?.forEach((item) => properties.set(item.propertyCode, {
      code: item.propertyCode,
      label: `${item.label || item.propertyCode}（复杂计算）`,
      kotlinType: item.kotlinType,
      required: !(item.nullable ?? false),
    }))
    source.relations
      ?.filter((relation) => relation.relationType === 'MANY_TO_ONE' || relation.relationType === 'ONE_TO_ONE')
      .forEach((relation) => {
        const code = `${relation.relationCode}Id`
        properties.set(code, {
          code,
          label: `${relation.label || relation.relationCode} ID`,
          kotlinType: 'Long',
          required: relation.required ?? false,
        })
      })
  }

  append(model)
  return [...properties.values()]
}

export function modelPropertyNames(model: ModelCommand, models: ModelCommand[] = []): string[] {
  return modelProperties(model, models).map((property) => property.code)
}

function property(code: string, kotlinType: string, required = false): ModelProperty {
  return { code, label: code, kotlinType, required }
}
