import type { JsonSchema, MappingMode } from './types'

export type SchemaValue = Record<string, unknown>
export interface SchemaField {
  key: string
  label: string
  description?: string
  schema: JsonSchema
  required: boolean
  depth: number
}
export interface SchemaIssue {
  path: string
  label: string
  code:
    | 'required'
    | 'enum'
    | 'integer'
    | 'number'
    | 'boolean'
    | 'string'
    | 'object'
    | 'array'
    | 'minimum'
    | 'maximum'
    | 'minLength'
    | 'maxLength'
    | 'minItems'
    | 'maxItems'
  limit?: number
}

export function isRecord(value: unknown): value is SchemaValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export interface SchemaContext {
  operations?: string[]
  transport?: string
  mode?: MappingMode
}

function visibleInContext(schema: JsonSchema, context: SchemaContext): boolean {
  const modes = schema['x-mode']
  if (schema['x-hidden'] || (modes?.length && context.mode && !modes.includes(context.mode))) {
    return false
  }
  if (
    schema['x-group'] === 'command' &&
    context.operations &&
    !context.operations.includes('ENCODE')
  ) {
    return false
  }
  const transports = schema['x-transports']
  if (transports?.length && context.transport && !transports.includes(context.transport)) {
    return false
  }
  return true
}

/** 按驱动能力与传输方式裁剪 Schema；渲染和校验共用同一份结果，隐藏字段不会阻断保存。 */
export function schemaForContext(
  schema: JsonSchema | undefined,
  context?: SchemaContext
): JsonSchema | undefined {
  if (!schema || !context) return schema
  const entries = Object.entries(schema.properties || {}).filter(([, child]) =>
    visibleInContext(child, context)
  )
  if (entries.length === Object.keys(schema.properties || {}).length && !schema.items) return schema
  const result: JsonSchema = { ...schema }
  if (schema.properties) {
    result.properties = Object.fromEntries(
      entries.map(([key, child]) => [key, schemaForContext(child, context) || child])
    )
  }
  if (schema.required) {
    result.required = schema.required.filter((key) => key in (result.properties || {}))
  }
  if (schema.items) result.items = schemaForContext(schema.items, context) || schema.items
  return result
}

/** 「继承连接」开启时把这些字段从点位表单与必填校验中一并移除。 */
export function omitSchemaKeys(
  schema: JsonSchema | undefined,
  keys: string[]
): JsonSchema | undefined {
  if (!schema || !keys.length) return schema
  const properties = { ...(schema.properties || {}) }
  for (const key of keys) delete properties[key]
  return {
    ...schema,
    properties,
    required: schema.required?.filter((key) => key in properties) || []
  }
}

/** 仅使用协议声明的默认值，空白数字不能被悄悄改成零或第一个枚举。 */
export function schemaDefaults(schema?: JsonSchema, value: SchemaValue = {}): SchemaValue {
  const result = JSON.parse(JSON.stringify(value)) as SchemaValue
  for (const [key, child] of Object.entries(schema?.properties || {})) {
    if (result[key] === undefined && child.default !== undefined) {
      result[key] = JSON.parse(JSON.stringify(child.default))
    }
    const current = result[key]
    if (child.type === 'object' && (current === undefined || isRecord(current))) {
      const nested = schemaDefaults(child, isRecord(current) ? current : {})
      if (Object.keys(nested).length) result[key] = nested
    }
  }
  return result
}

export function schemaFields(schema?: JsonSchema, prefix = '', depth = 0): SchemaField[] {
  return Object.entries(schema?.properties || {}).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    const field = {
      key: path,
      label: child.title || key,
      description: child.description,
      schema: child,
      required: schema?.required?.includes(key) || false,
      depth
    }
    return child.type === 'object' ? [field, ...schemaFields(child, path, depth + 1)] : [field]
  })
}

export function schemaValue(values: SchemaValue, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((current, key) => (isRecord(current) ? current[key] : undefined), values)
}

export function setSchemaValue(values: SchemaValue, path: string, value: unknown) {
  const parts = path.split('.')
  if (parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))) {
    throw new Error('非法字段路径')
  }
  let target = values
  for (const part of parts.slice(0, -1)) {
    if (!isRecord(target[part])) target[part] = {}
    target = target[part] as SchemaValue
  }
  if (value === undefined) delete target[parts.at(-1)!]
  else target[parts.at(-1)!] = value
}

/** 校验嵌套对象和数组行；未启用的可选对象不要求填写其内部必填项。 */
export function schemaIssues(
  schema: JsonSchema | undefined,
  values: unknown,
  path = '',
  label = path,
  required = false
): SchemaIssue[] {
  if (!schema) return []
  const issue = (code: SchemaIssue['code'], limit?: number): SchemaIssue[] => [
    { path, label, code, limit }
  ]
  if (values === undefined || values === null || values === '')
    return required ? issue('required') : []
  if (schema.enum && !schema.enum.includes(values)) return issue('enum')
  if (schema.type === 'object' || schema.properties) {
    if (!isRecord(values)) return issue('object')
    return Object.entries(schema.properties || {}).flatMap(([key, child]) =>
      schemaIssues(
        child,
        values[key],
        path ? `${path}.${key}` : key,
        child.title || key,
        schema.required?.includes(key)
      )
    )
  }
  if (schema.type === 'array') {
    if (!Array.isArray(values)) return issue('array')
    if (schema.minItems !== undefined && values.length < schema.minItems)
      return issue('minItems', schema.minItems)
    if (schema.maxItems !== undefined && values.length > schema.maxItems)
      return issue('maxItems', schema.maxItems)
    return values.flatMap((value, index) =>
      schemaIssues(schema.items, value, `${path}.${index}`, `${label} ${index + 1}`, true)
    )
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    if (typeof values !== 'number' || !Number.isFinite(values)) return issue(schema.type)
    if (schema.type === 'integer' && !Number.isInteger(values)) return issue('integer')
    if (schema.minimum !== undefined && values < schema.minimum)
      return issue('minimum', schema.minimum)
    if (schema.maximum !== undefined && values > schema.maximum)
      return issue('maximum', schema.maximum)
  }
  if (schema.type === 'boolean' && typeof values !== 'boolean') return issue('boolean')
  if (schema.type === 'string') {
    if (typeof values !== 'string') return issue('string')
    if (schema.minLength !== undefined && values.length < schema.minLength)
      return issue('minLength', schema.minLength)
    if (schema.maxLength !== undefined && values.length > schema.maxLength)
      return issue('maxLength', schema.maxLength)
  }
  return []
}

export function schemaErrors(schema: JsonSchema | undefined, values: SchemaValue): string[] {
  const labels: Record<SchemaIssue['code'], string> = {
    required: '不能为空',
    enum: '取值不合法',
    integer: '必须为整数',
    number: '必须为数值',
    boolean: '必须为布尔值',
    string: '必须为文本',
    object: '必须为对象',
    array: '必须为数组',
    minimum: '小于最小值',
    maximum: '超过最大值',
    minLength: '文本过短',
    maxLength: '文本过长',
    minItems: '条目不足',
    maxItems: '条目过多'
  }
  return schemaIssues(schema, values).map((issue) => `${issue.label}${labels[issue.code]}`)
}

export function parseJsonObject(text: string, label: string): SchemaValue {
  const value: unknown = JSON.parse(text)
  if (!isRecord(value)) throw new Error(`${label}必须是 JSON 对象`)
  return value
}

/** 老驱动缺少数组元素 Schema 时，从已有数据推导表单形状，原配置仍是唯一事实源。 */
export function inferredSchema(value: unknown): JsonSchema {
  if (Array.isArray(value))
    return {
      type: 'array',
      items: value.length ? inferredSchema(value[0]) : { type: 'string' }
    }
  if (isRecord(value))
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, inferredSchema(child)])
      )
    }
  return {
    type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string'
  }
}
