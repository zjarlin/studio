// WoT Thing Model 文档与表格行之间的无损映射。
// 表格只负责展示和编辑平台实际消费的字段，未建模字段保留在 extra 中，发布时原样回写。
export type JsonObject = Record<string, any>

export const thingModelContext = 'https://www.w3.org/2022/wot/td/v1.1'
export const thingModelType = 'tm:ThingModel'
/** 属性枚举绑定的系统字典类型；作为 WoT 扩展字段随文档往返，服务端只做标准模型校验。 */
export const thingModelDictExtension = 'x-dict-type'

export const propertyTypes = ['', 'number', 'integer', 'string', 'boolean', 'object', 'array', 'null']

export interface ThingPropertyRow {
  rid: string
  key: string
  title: string
  type: string
  unit: string
  readOnly: boolean
  writeOnly: boolean
  /** 枚举候选来源的系统字典类型；为空表示纯手工枚举。 */
  dictType: string
  enumText: string
  defaultText: string
  hasDefault: boolean
  minimum: string
  maximum: string
  description: string
  extra: JsonObject
}

export interface ThingActionRow {
  rid: string
  key: string
  title: string
  description: string
  input: string
  output: string
  extra: JsonObject
}

export interface ThingEventRow {
  rid: string
  key: string
  title: string
  description: string
  data: string
  extra: JsonObject
}

export interface ThingModelRows {
  title: string
  description: string
  properties: ThingPropertyRow[]
  actions: ThingActionRow[]
  events: ThingEventRow[]
  extra: JsonObject
}

const propertyKeys = ['title', 'description', 'type', 'unit', 'readOnly', 'writeOnly', 'enum', 'default', 'minimum', 'maximum', thingModelDictExtension]
const actionKeys = ['title', 'description', 'input', 'output']
const eventKeys = ['title', 'description', 'data']
const documentKeys = ['title', 'description', 'properties', 'actions', 'events']

let rowSequence = 0

function nextRowId() {
  rowSequence += 1
  return `row-${rowSequence}`
}

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function omit(source: unknown, keys: string[]): JsonObject {
  const result: JsonObject = {}
  if (!isObject(source)) return result
  for (const [key, value] of Object.entries(source)) {
    if (!keys.includes(key)) result[key] = value
  }
  return result
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value)
}

function numberText(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

function enumToText(value: unknown): string {
  return Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ') : ''
}

function defaultValueText(value: unknown): string {
  if (value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** 枚举列以逗号分隔；能解析成 JSON 字面量的按字面量处理，否则按字符串处理。 */
export function parseEnumText(value: string): unknown[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map(parseScalar)
}

/** 默认值列能解析成 JSON 字面量（数字/布尔/对象/数组）就按字面量处理，否则按字符串处理。 */
export function parseScalar(value: string): unknown {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function parseSchemaText(value: string, label: string, errors: string[]): JsonObject | undefined {
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  try {
    const parsed = JSON.parse(trimmed)
    if (!isObject(parsed)) throw new Error('not an object')
    return parsed
  } catch {
    errors.push(`${label}必须是 JSON 对象`)
    return undefined
  }
}

/** 新建物模型的默认文档；标题与示例属性由调用方按语言传入。 */
export function newThingModelDocument(title: string, propertyTitle: string): string {
  return JSON.stringify(
    {
      '@context': thingModelContext,
      '@type': thingModelType,
      title,
      properties: {
        temperature: { title: propertyTitle, type: 'number', readOnly: true }
      },
      actions: {},
      events: {}
    },
    null,
    2
  )
}

export function emptyThingModelRows(title = '设备模型'): ThingModelRows {
  return { title, description: '', properties: [], actions: [], events: [], extra: {} }
}

/** 解析已发布模型或导入文件的 JSON，保留未建模字段以便无损回写。 */
export function parseThingModelRows(document: string): ThingModelRows {
  const trimmed = document.trim()
  if (trimmed === '') return emptyThingModelRows()
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new Error('物模型文档不是合法 JSON')
  }
  if (!isObject(parsed)) throw new Error('物模型文档必须是 JSON 对象')
  const properties = isObject(parsed.properties) ? parsed.properties : {}
  const actions = isObject(parsed.actions) ? parsed.actions : {}
  const events = isObject(parsed.events) ? parsed.events : {}
  return {
    title: text(parsed.title),
    description: text(parsed.description),
    properties: Object.entries(properties).map(([key, definition]) => ({
      rid: nextRowId(),
      key,
      title: text((definition as JsonObject)?.title),
      type: text((definition as JsonObject)?.type),
      unit: text((definition as JsonObject)?.unit),
      readOnly: (definition as JsonObject)?.readOnly === true,
      writeOnly: (definition as JsonObject)?.writeOnly === true,
      dictType: text((definition as JsonObject)?.[thingModelDictExtension]),
      enumText: enumToText((definition as JsonObject)?.enum),
      defaultText: defaultValueText((definition as JsonObject)?.default),
      hasDefault: Object.prototype.hasOwnProperty.call(definition, 'default'),
      minimum: numberText((definition as JsonObject)?.minimum),
      maximum: numberText((definition as JsonObject)?.maximum),
      description: text((definition as JsonObject)?.description),
      extra: omit(definition, propertyKeys),
    })),
    actions: Object.entries(actions).map(([key, definition]) => ({
      rid: nextRowId(),
      key,
      title: text((definition as JsonObject)?.title),
      description: text((definition as JsonObject)?.description),
      input: isObject((definition as JsonObject)?.input) ? JSON.stringify((definition as JsonObject).input) : '',
      output: isObject((definition as JsonObject)?.output) ? JSON.stringify((definition as JsonObject).output) : '',
      extra: omit(definition, actionKeys),
    })),
    events: Object.entries(events).map(([key, definition]) => ({
      rid: nextRowId(),
      key,
      title: text((definition as JsonObject)?.title),
      description: text((definition as JsonObject)?.description),
      data: isObject((definition as JsonObject)?.data) ? JSON.stringify((definition as JsonObject).data) : '',
      extra: omit(definition, eventKeys),
    })),
    extra: omit(parsed, documentKeys),
  }
}

function buildProperty(row: ThingPropertyRow): JsonObject {
  const schema: JsonObject = {}
  if (row.type) schema.type = row.type
  if (row.title) schema.title = row.title
  if (row.description) schema.description = row.description
  if (row.unit) schema.unit = row.unit
  if (row.readOnly) schema.readOnly = true
  if (row.writeOnly) schema.writeOnly = true
  const minimum = Number(row.minimum)
  const maximum = Number(row.maximum)
  if (row.minimum.trim() !== '' && Number.isFinite(minimum)) schema.minimum = minimum
  if (row.maximum.trim() !== '' && Number.isFinite(maximum)) schema.maximum = maximum
  const allowed = parseEnumText(row.enumText)
  if (allowed.length) schema.enum = allowed
  if (row.defaultText.trim() !== '' || row.hasDefault) schema.default = parseScalar(row.defaultText)
  if (row.dictType) schema[thingModelDictExtension] = row.dictType
  for (const [key, value] of Object.entries(row.extra)) {
    if (!(key in schema)) schema[key] = value
  }
  return schema
}

function buildAction(row: ThingActionRow, errors: string[]): JsonObject {
  const action: JsonObject = {}
  if (row.title) action.title = row.title
  if (row.description) action.description = row.description
  const input = parseSchemaText(row.input, `${row.key || '动作'}的输入参数`, errors)
  if (input) action.input = input
  const output = parseSchemaText(row.output, `${row.key || '动作'}的输出参数`, errors)
  if (output) action.output = output
  for (const [key, value] of Object.entries(row.extra)) {
    if (!(key in action)) action[key] = value
  }
  return action
}

function buildEvent(row: ThingEventRow, errors: string[]): JsonObject {
  const event: JsonObject = {}
  if (row.title) event.title = row.title
  if (row.description) event.description = row.description
  const data = parseSchemaText(row.data, `${row.key || '事件'}的数据定义`, errors)
  if (data) event.data = data
  for (const [key, value] of Object.entries(row.extra)) {
    if (!(key in event)) event[key] = value
  }
  return event
}

/** 生成发布用的 Thing Model 文档；未建模字段按 extra 原样回写。 */
export function buildThingModelDocument(rows: ThingModelRows): string {
  const errors: string[] = []
  const document: JsonObject = {}
  document['@context'] = rows.extra['@context'] ?? thingModelContext
  document['@type'] = rows.extra['@type'] ?? thingModelType
  if (rows.extra.id !== undefined) document.id = rows.extra.id
  if (rows.title) document.title = rows.title
  if (rows.description) document.description = rows.description
  for (const [key, value] of Object.entries(rows.extra)) {
    if (!(key in document)) document[key] = value
  }
  document.properties = Object.fromEntries(rows.properties.filter((row) => row.key).map((row) => [row.key, buildProperty(row)]))
  document.actions = Object.fromEntries(rows.actions.filter((row) => row.key).map((row) => [row.key, buildAction(row, errors)]))
  document.events = Object.fromEntries(rows.events.filter((row) => row.key).map((row) => [row.key, buildEvent(row, errors)]))
  return JSON.stringify(document, null, 2)
}

function duplicateKeys(rows: { key: string }[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const row of rows) {
    if (seen.has(row.key)) duplicates.add(row.key)
    seen.add(row.key)
  }
  return [...duplicates]
}

/** 发布前的本地校验，与后端 Thing Model 校验保持同一语义层次。 */
export function validateThingModelRows(rows: ThingModelRows): string[] {
  const errors: string[] = []
  if (rows.extra['@type'] !== undefined && rows.extra['@type'] !== thingModelType) {
    errors.push(`只能发布 Thing Model：文档 @type 必须为 ${thingModelType}`)
  }
  if (!rows.title.trim()) errors.push('模型标题不能为空')
  const interactionRows: { key: string }[] = [...rows.properties, ...rows.actions, ...rows.events]
  interactionRows.forEach((row) => {
    if (!row.key.trim()) errors.push('存在未填写标识的行')
    else if (/\s/.test(row.key)) errors.push(`标识不能包含空白字符：${row.key}`)
  })
  duplicateKeys(rows.properties).forEach((key) => errors.push(`属性标识重复：${key}`))
  duplicateKeys(rows.actions).forEach((key) => errors.push(`动作标识重复：${key}`))
  duplicateKeys(rows.events).forEach((key) => errors.push(`事件标识重复：${key}`))
  rows.properties.forEach((row) => {
    const label = row.key || '属性'
    // 同时只读+只写会让该属性在模板点位页两个地址框都被禁用，组件永远无法采集。
    if (row.readOnly && row.writeOnly) errors.push(`${label}不能同时标记「只读」和「只写」`)
    if ((row.type === 'number' || row.type === 'integer') && row.minimum.trim() !== '' && !Number.isFinite(Number(row.minimum))) errors.push(`${label}的最小值必须是数值`)
    if ((row.type === 'number' || row.type === 'integer') && row.maximum.trim() !== '' && !Number.isFinite(Number(row.maximum))) errors.push(`${label}的最大值必须是数值`)
    if (row.enumText.trim() !== '' && parseEnumText(row.enumText).length === 0) errors.push(`${label}的枚举至少需要一个取值`)
  })
  rows.actions.forEach((row) => {
    parseSchemaText(row.input, `${row.key || '动作'}的输入参数`, errors)
    parseSchemaText(row.output, `${row.key || '动作'}的输出参数`, errors)
  })
  rows.events.forEach((row) => parseSchemaText(row.data, `${row.key || '事件'}的数据定义`, errors))
  return errors
}

export function createPropertyRow(key = 'property'): ThingPropertyRow {
  return { rid: nextRowId(), key, title: '', type: 'number', unit: '', readOnly: false, writeOnly: false, dictType: '', enumText: '', defaultText: '', hasDefault: false, minimum: '', maximum: '', description: '', extra: {} }
}

export function createActionRow(key = 'action'): ThingActionRow {
  return { rid: nextRowId(), key, title: '', description: '', input: '', output: '', extra: {} }
}

export function createEventRow(key = 'event'): ThingEventRow {
  return { rid: nextRowId(), key, title: '', description: '', data: '', extra: {} }
}

/** 生成不与现有行冲突的标识，避免用户添加行后立即出现重复标识。 */
export function uniqueKey(keys: string[], base: string): string {
  if (!keys.includes(base)) return base
  let index = 2
  while (keys.includes(`${base}${index}`)) index += 1
  return `${base}${index}`
}

/** 在列表内上移/下移一行，越界时保持原顺序。 */
export function moveRow<T>(rows: T[], index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= rows.length) return
  const [row] = rows.splice(index, 1)
  rows.splice(target, 0, row)
}
