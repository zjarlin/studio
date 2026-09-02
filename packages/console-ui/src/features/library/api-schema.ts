import type { ApiSchema, DtoCommand, ModelCommand } from '@generated/openapi/models'

export type ApiSchemaKind =
  | 'string'
  | 'long'
  | 'int'
  | 'double'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'date-time'
  | 'object'
  | 'array'
  | 'reference'
  | 'oneOf'

export interface ApiSchemaTypeOption {
  value: string
  label: string
  modelCode: string | null
  dtoCode: string
}

export function apiSchemaKind(schema: ApiSchema): ApiSchemaKind {
  if (schema.oneOf?.length) return 'oneOf'
  if (schema.typeRef) return 'reference'
  if (schema.type === 'object') return 'object'
  if (schema.type === 'array') return 'array'
  if (schema.type === 'boolean') return 'boolean'
  if (schema.type === 'integer' && schema.format === 'int64') return 'long'
  if (schema.type === 'integer') return 'int'
  if (schema.type === 'number' && schema.format === 'decimal') return 'decimal'
  if (schema.type === 'number') return 'double'
  if (schema.format === 'date') return 'date'
  if (schema.format === 'date-time') return 'date-time'
  return 'string'
}

export function apiSchemaForKind(kind: ApiSchemaKind, firstType?: ApiSchemaTypeOption): ApiSchema {
  switch (kind) {
    case 'long': return { type: 'integer', format: 'int64' }
    case 'int': return { type: 'integer', format: 'int32' }
    case 'double': return { type: 'number', format: 'double' }
    case 'decimal': return { type: 'number', format: 'decimal' }
    case 'boolean': return { type: 'boolean' }
    case 'date': return { type: 'string', format: 'date' }
    case 'date-time': return { type: 'string', format: 'date-time' }
    case 'object': return { type: 'object', properties: {}, required: [] }
    case 'array': return { type: 'array', items: apiSchemaForKind('string') }
    case 'reference': return { typeRef: firstType ? { modelCode: firstType.modelCode, dtoCode: firstType.dtoCode } : { modelCode: null, dtoCode: '' } }
    case 'oneOf': return { oneOf: [apiSchemaForKind('string'), apiSchemaForKind('long')] }
    default: return { type: 'string' }
  }
}

export function normalizeApiSchema(schema: ApiSchema): ApiSchema {
  const description = schema.description?.trim() || undefined
  if (schema.oneOf?.length) {
    return { oneOf: schema.oneOf.map(normalizeApiSchema), ...(description ? { description } : {}) }
  }
  if (schema.typeRef) {
    return { typeRef: schema.typeRef, ...(description ? { description } : {}) }
  }
  if (schema.type === 'object') {
    const properties = Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([name, child]) => [name, normalizeApiSchema(child)]),
    )
    const required = (schema.required ?? []).filter((name) => name in properties)
    return { type: 'object', properties, required, ...(description ? { description } : {}) }
  }
  if (schema.type === 'array') {
    return { type: 'array', items: normalizeApiSchema(schema.items ?? apiSchemaForKind('string')), ...(description ? { description } : {}) }
  }
  return {
    type: schema.type ?? 'string',
    ...(schema.format ? { format: schema.format } : {}),
    ...(schema.enumValues?.length ? { enumValues: schema.enumValues } : {}),
    ...(description ? { description } : {}),
  }
}

export function apiSchemaReferenceValue(schema: ApiSchema): string {
  if (!schema.typeRef) return ''
  return schema.typeRef.modelCode ? `entity:${schema.typeRef.modelCode}` : `dto:${schema.typeRef.dtoCode}`
}

export function buildApiSchemaTypeOptions(models: ModelCommand[], dtos: DtoCommand[]): ApiSchemaTypeOption[] {
  return [
    ...models
      .filter((model) => model.modelType === 'ENTITY')
      .map((model) => ({
        value: `entity:${model.modelCode}`,
        label: `${model.className || model.modelCode} · 实体`,
        modelCode: model.modelCode,
        dtoCode: '',
      })),
    ...dtos
      .filter((dto) => dto.kind !== 'STRUCTURE')
      .map((dto) => ({
        value: `dto:${dto.dtoCode}`,
        label: `${dto.className || dto.dtoCode} · DTO`,
        modelCode: null,
        dtoCode: dto.dtoCode,
      })),
  ]
}

export function nextApiSchemaPropertyName(properties: Record<string, ApiSchema>): string {
  let index = Object.keys(properties).length + 1
  while (`field${index}` in properties) index += 1
  return `field${index}`
}
