import type { ModelCommand } from '@generated/openapi/models'
import { EntityConfigCommandBaseMode as BaseModes } from '@generated/openapi/models'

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

export function modelPropertyNames(model: Pick<ModelCommand, 'entityConfig' | 'fields'>): string[] {
  const config = model.entityConfig
  const baseModels = config?.baseMode === BaseModes.INHERITED
    ? []
    : (config?.baseModels?.length ? config.baseModels : ['BASE_ENTITY'])
  const inheritedProperties = config?.inheritedProperties?.map((property) => property.name) ?? []
  const baseProperties = baseModels.flatMap((baseModel) => BASE_MODEL_PROPERTIES[baseModel] ?? [])
  const fieldProperties = model.fields?.map((field) => field.fieldCode) ?? []
  return [...new Set([...baseProperties, ...inheritedProperties, ...fieldProperties])]
}
