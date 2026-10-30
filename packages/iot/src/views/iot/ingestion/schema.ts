import type { JsonSchema } from './types'

export type SchemaValue = Record<string, any>

export interface SchemaField {
  key: string
  label: string
  description?: string
  schema: JsonSchema
  required: boolean
  depth: number
}

export function schemaDefaults(schema?: JsonSchema, value?: Record<string, unknown>): SchemaValue {
  const result: SchemaValue = { ...(value || {}) }
  for (const field of schemaFields(schema)) {
    if (schemaValue(result, field.key) !== undefined) continue
    if (field.schema.type === 'object') setSchemaValue(result, field.key, {})
    else if (field.schema.type === 'array') setSchemaValue(result, field.key, [])
    else if (field.schema.enum?.length) setSchemaValue(result, field.key, field.schema.enum[0])
    else if (field.schema.type === 'boolean') setSchemaValue(result, field.key, false)
    else if (field.schema.type === 'integer' || field.schema.type === 'number') setSchemaValue(result, field.key, 0)
    else setSchemaValue(result, field.key, '')
  }
  return result
}

export function schemaFields(schema?: JsonSchema, prefix = '', depth = 0): SchemaField[] {
  if (!schema?.properties) return []
  const required = new Set(schema.required || [])
  return Object.entries(schema.properties).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    const current: SchemaField = {
      key: path,
      label: child.title || key,
      description: child.description,
      schema: child,
      required: required.has(key),
      depth
    }
    return child.type === 'object' ? [current, ...schemaFields(child, path, depth + 1)] : [current]
  })
}

export function schemaValue(values: SchemaValue, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (!current || typeof current !== 'object') return undefined
    return (current as Record<string, unknown>)[key]
  }, values)
}

export function setSchemaValue(values: SchemaValue, path: string, value: unknown) {
  const parts = path.split('.')
  let target = values
  parts.slice(0, -1).forEach((part) => {
    if (!target[part] || typeof target[part] !== 'object' || Array.isArray(target[part])) target[part] = {}
    target = target[part]
  })
  target[parts.at(-1)!] = value
}

export function schemaErrors(schema: JsonSchema | undefined, values: SchemaValue): string[] {
  if (!schema) return []
  const errors: string[] = []
  for (const field of schemaFields(schema)) {
    const value = schemaValue(values, field.key)
    const empty = value === undefined || value === null || value === ''
    if (field.required && empty && field.schema.type !== 'boolean') errors.push(`${field.label}不能为空`)
    if (field.schema.enum?.length && !empty && !field.schema.enum.includes(value)) errors.push(`${field.label}取值不合法`)
    if (!empty && field.schema.type === 'integer' && !Number.isInteger(Number(value))) errors.push(`${field.label}必须为整数`)
    if (!empty && field.schema.type === 'number' && !Number.isFinite(Number(value))) errors.push(`${field.label}必须为数值`)
  }
  return errors
}

export function parseJsonObject(text: string, label: string): Record<string, unknown> {
  const value = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}必须是 JSON 对象`)
  return value as Record<string, unknown>
}
