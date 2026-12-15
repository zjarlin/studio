// WoT Thing Model 文档与表格行之间的无损映射。
// 表格只负责展示和编辑平台实际消费的字段，未建模字段保留在 extra 中，发布时原样回写。
//
// **标识一律由名称派生**：模型标题 → 模型标识，属性/动作/事件的名称 → 对应键。
// 派生规则只有一份（`@zjarlin/ui-foundation/value/name-identifier`：中文转拼音 + camelCase），
// 已经写进文档的键在再次编辑时**不再重算** —— 那是已落库的标识，改了会让点位绑定全部失联。
import { IDENTIFIER_MAX_LENGTH, uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

export type JsonObject = Record<string, any>

export const thingModelContext = 'https://www.w3.org/2022/wot/td/v1.1'
export const thingModelType = 'tm:ThingModel'
/** 属性枚举绑定的系统字典类型；作为 WoT 扩展字段随文档往返，服务端只做标准模型校验。 */
export const thingModelDictExtension = 'x-dict-type'

export const propertyTypes = ['', 'number', 'integer', 'string', 'boolean', 'object', 'array', 'null']

/** 物模型网格的句柄：提交 pending 输入、刷新派生单元格、把焦点交给新增行的名称列。 */
export interface ThingModelGridHandle {
  stopEditing: () => void
  refreshCells: () => void
  focusTitleOfLastRow: () => void
}

/** 下拉候选项：枚举列与字典列共用的最小形状。 */
export interface ThingSelectOption {
  label: string
  value: string
}

export interface ThingPropertyRow {
  rid: string
  /** 已落库（或来自导入文件）的键：只读，标题再改也不重算。 */
  keyLocked: boolean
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
  keyLocked: boolean
  key: string
  title: string
  description: string
  input: string
  output: string
  extra: JsonObject
}

export interface ThingEventRow {
  rid: string
  keyLocked: boolean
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

/**
 * 文档字段与网格单元格都可能是 null/undefined：AG Grid 清空文本单元格时写回的是 null
 * 而非空串，所有字符串处理（trim / split / JSON.parse）都必须先经过这里归一化。
 */
function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value)
}

/** 行数组或 extra 缺失时按空值处理，避免半成品草稿让发布流程抛异常。 */
function rowsOf<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : []
}

function extraOf(value: unknown): JsonObject {
  return isObject(value) ? value : {}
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
export function parseEnumText(value: unknown): unknown[] {
  return text(value)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map(parseScalar)
}

/** 默认值列能解析成 JSON 字面量（数字/布尔/对象/数组）就按字面量处理，否则按字符串处理。 */
export function parseScalar(value: unknown): unknown {
  const trimmed = text(value).trim()
  if (trimmed === '') return ''
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

function parseSchemaText(value: unknown, label: string, errors: string[]): JsonObject | undefined {
  const trimmed = text(value).trim()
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

/**
 * 新建物模型的默认文档；标题与示例属性由调用方按语言传入。
 *
 * 示例属性的键**由属性名派生**（`温度` → `wenDu`），不再写死 `temperature`：
 * 写死会让中文界面出现「名称=温度、标识=temperature」这种两套语言并存的模型。
 */
export function newThingModelDocument(title: string, propertyTitle: string): string {
  const propertyKey = identifierFromName(propertyTitle)
  return JSON.stringify(
    {
      '@context': thingModelContext,
      '@type': thingModelType,
      title,
      properties: propertyKey === '' ? {} : { [propertyKey]: { title: propertyTitle, type: 'number', readOnly: true } },
      actions: {},
      events: {}
    },
    null,
    2
  )
}

/**
 * 模型标题 → 模型标识。标题为空或没有任何可用字母/数字时返回空串，
 * 由调用方报「请填写模型标题」而不是编一个 `untitled`。
 */
export function modelKeyOfTitle(title: unknown): string {
  return identifierFromName(title)
}

/** 模型文档 → 模型标识：按文档里的 `title` 派生，文档坏了返回空串（不抛，校验另有出口）。 */
export function modelKeyOfDocument(document: unknown): string {
  try {
    const parsed = JSON.parse(text(document))
    return isObject(parsed) ? modelKeyOfTitle(parsed.title) : ''
  } catch {
    return ''
  }
}

export function emptyThingModelRows(title = '设备模型'): ThingModelRows {
  return { title, description: '', properties: [], actions: [], events: [], extra: {} }
}

/**
 * 解析 JSON 为表格行，保留未建模字段以便无损回写。
 *
 * `lockKeys` 决定解析出来的键是不是**已落库的标识**（默认是）：
 *
 * - 编辑已有模型 → `true`：库里那个键已经写进点位/告警/组态，改标题也不能动它；
 * - 新建草稿（含导入的文件）→ `false`：这个键还没进过库、没有任何外部引用，
 *   所以它跟着名称派生。否则默认示例行（`温度`/`wenDu`）一改名就露馅 ——
 *   用户看到「名称改了、标识没变」，会以为标识那一列坏了。
 */
export function parseThingModelRows(document: string, options: { lockKeys?: boolean } = {}): ThingModelRows {
  const lockKeys = options.lockKeys !== false
  const trimmed = text(document).trim()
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
      keyLocked: lockKeys,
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
      keyLocked: lockKeys,
      key,
      title: text((definition as JsonObject)?.title),
      description: text((definition as JsonObject)?.description),
      input: isObject((definition as JsonObject)?.input) ? JSON.stringify((definition as JsonObject).input) : '',
      output: isObject((definition as JsonObject)?.output) ? JSON.stringify((definition as JsonObject).output) : '',
      extra: omit(definition, actionKeys),
    })),
    events: Object.entries(events).map(([key, definition]) => ({
      rid: nextRowId(),
      keyLocked: lockKeys,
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
  const minimumText = text(row.minimum)
  const maximumText = text(row.maximum)
  const minimum = Number(minimumText)
  const maximum = Number(maximumText)
  if (minimumText.trim() !== '' && Number.isFinite(minimum)) schema.minimum = minimum
  if (maximumText.trim() !== '' && Number.isFinite(maximum)) schema.maximum = maximum
  const allowed = parseEnumText(row.enumText)
  if (allowed.length) schema.enum = allowed
  if (text(row.defaultText).trim() !== '' || row.hasDefault) schema.default = parseScalar(row.defaultText)
  if (row.dictType) schema[thingModelDictExtension] = row.dictType
  for (const [key, value] of Object.entries(extraOf(row.extra))) {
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
  for (const [key, value] of Object.entries(extraOf(row.extra))) {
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
  for (const [key, value] of Object.entries(extraOf(row.extra))) {
    if (!(key in event)) event[key] = value
  }
  return event
}

/** 生成发布用的 Thing Model 文档；未建模字段按 extra 原样回写。 */
export function buildThingModelDocument(rows: ThingModelRows): string {
  const errors: string[] = []
  const document: JsonObject = {}
  const extra = extraOf(rows.extra)
  document['@context'] = extra['@context'] ?? thingModelContext
  document['@type'] = extra['@type'] ?? thingModelType
  if (extra.id !== undefined) document.id = extra.id
  if (text(rows.title)) document.title = rows.title
  if (text(rows.description)) document.description = rows.description
  for (const [key, value] of Object.entries(extra)) {
    if (!(key in document)) document[key] = value
  }
  document.properties = Object.fromEntries(rowsOf(rows.properties).filter((row) => text(row.key)).map((row) => [row.key, buildProperty(row)]))
  document.actions = Object.fromEntries(rowsOf(rows.actions).filter((row) => text(row.key)).map((row) => [row.key, buildAction(row, errors)]))
  document.events = Object.fromEntries(rowsOf(rows.events).filter((row) => text(row.key)).map((row) => [row.key, buildEvent(row, errors)]))
  return JSON.stringify(document, null, 2)
}

function duplicateKeys(rows: { key: string }[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const row of rows) {
    const key = text(row.key)
    if (seen.has(key)) duplicates.add(key)
    seen.add(key)
  }
  return [...duplicates]
}

/** 发布前的本地校验，与后端 Thing Model 校验保持同一语义层次。 */
export function validateThingModelRows(rows: ThingModelRows): string[] {
  const errors: string[] = []
  const extra = extraOf(rows.extra)
  if (extra['@type'] !== undefined && extra['@type'] !== thingModelType) {
    errors.push(`只能发布 Thing Model：文档 @type 必须为 ${thingModelType}`)
  }
  if (!text(rows.title).trim()) errors.push('模型标题不能为空')
  const properties = rowsOf(rows.properties)
  const actions = rowsOf(rows.actions)
  const events = rowsOf(rows.events)
  const interactionRows: { key: string; title: string; keyLocked?: boolean }[] = [...properties, ...actions, ...events]
  interactionRows.forEach((row) => {
    const label = text(row.title).trim()
    const key = text(row.key).trim()
    // 本会话新增的行（未锁定）：标识由名称派生，没有名称就没有标识 ——
    // 报错要指向用户真正能改的那一列，而不是一个只读框。
    if (!row.keyLocked && !label) errors.push('存在未填写名称的行（标识由名称自动生成）')
    if (!key) errors.push(`「${label || '未命名'}」的标识为空：请先填写名称`)
    else if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(key)) errors.push(`标识不合法：${key}`)
  })
  duplicateKeys(properties).forEach((key) => errors.push(`属性标识重复：${key}`))
  duplicateKeys(actions).forEach((key) => errors.push(`动作标识重复：${key}`))
  duplicateKeys(events).forEach((key) => errors.push(`事件标识重复：${key}`))
  properties.forEach((row) => {
    const label = text(row.key) || '属性'
    // 同时只读+只写会让「接入」页的两个地址框都不可填，组件永远无法采集。
    if (row.readOnly && row.writeOnly) errors.push(`${label}不能同时标记「只读」和「只写」`)
    const minimumText = text(row.minimum)
    const maximumText = text(row.maximum)
    if ((row.type === 'number' || row.type === 'integer') && minimumText.trim() !== '' && !Number.isFinite(Number(minimumText))) errors.push(`${label}的最小值必须是数值`)
    if ((row.type === 'number' || row.type === 'integer') && maximumText.trim() !== '' && !Number.isFinite(Number(maximumText))) errors.push(`${label}的最大值必须是数值`)
    if (text(row.enumText).trim() !== '' && parseEnumText(row.enumText).length === 0) errors.push(`${label}的枚举至少需要一个取值`)
  })
  actions.forEach((row) => {
    parseSchemaText(row.input, `${text(row.key) || '动作'}的输入参数`, errors)
    parseSchemaText(row.output, `${text(row.key) || '动作'}的输出参数`, errors)
  })
  events.forEach((row) => parseSchemaText(row.data, `${text(row.key) || '事件'}的数据定义`, errors))
  return errors
}

/**
 * 新增行：`key` 留空，等名称填进来再派生（见 `keyForTitle`）。
 *
 * 编辑器会传 `property` / `action` / `event` 这类临时键，只用于「表格 ↔ JSON」往返时不丢行；
 * 它不是给人看的：名称为空时表格显示「填写名称后自动生成」（见 `thingModelColumns.ts`），
 * 发布校验也会拦下「有键无名」的残留（见 `validateThingModelRows`），不会作为标识落库。
 */
export function createPropertyRow(key = ''): ThingPropertyRow {
  return { rid: nextRowId(), keyLocked: false, key, title: '', type: 'number', unit: '', readOnly: false, writeOnly: false, dictType: '', enumText: '', defaultText: '', hasDefault: false, minimum: '', maximum: '', description: '', extra: {} }
}

export function createActionRow(key = ''): ThingActionRow {
  return { rid: nextRowId(), keyLocked: false, key, title: '', description: '', input: '', output: '', extra: {} }
}

export function createEventRow(key = ''): ThingEventRow {
  return { rid: nextRowId(), keyLocked: false, key, title: '', description: '', data: '', extra: {} }
}

/**
 * 名称 → 与同表其它行不冲突的键。`温度` → `wenDu`，重名时 `wenDu2`、`wenDu3`…
 *
 * 只在「这一行还没进过库」时调用（新增行、或标题仍在编辑中的本会话新行）：
 * 已落库的键再重算会让点位绑定全部失联，那正是「标识只读」要防的事。
 */
export function keyForTitle(title: unknown, taken: Iterable<string>): string {
  const base = identifierFromName(title, IDENTIFIER_MAX_LENGTH)
  return uniqueIdentifier(base, taken, IDENTIFIER_MAX_LENGTH)
}

/**
 * 名称变了就把这一行的键跟着重算（**仅限未锁定的行**），返回是否改动。
 *
 * `taken` 必须排除本行自己的键，否则「重算成同一个值」会被自己占着而变成 `wenDu2`。
 * 这是「标识由名称派生」在表格编辑时的唯一入口：锁定的行原样返回 false。
 *
 * 名称为空时**保留现有的键**（对刚添加的行来说就是 `property` 这类临时键）：
 * 派生出空串会让 `buildThingModelDocument()` 把这一行从文档里丢掉，于是
 * 「加了一行 → 切到 JSON 看一眼 → 切回来」那行就没了。缺名称由发布校验报出来，
 * 不靠「把行悄悄删掉」表达。
 */
export function syncRowKey(row: { keyLocked: boolean; key: string; title: string }, taken: Iterable<string>): boolean {
  if (row.keyLocked) return false
  const next = keyForTitle(row.title, [...taken].filter((key) => key !== row.key))
  if (next === '' || next === row.key) return false
  row.key = next
  return true
}

/** 在列表内上移/下移一行，越界时保持原顺序。 */
export function moveRow<T>(rows: T[], index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= rows.length) return
  const [row] = rows.splice(index, 1)
  rows.splice(target, 0, row)
}

/**
 * 两份物模型文档是否会让「保存」产生任何实质变化。
 *
 * 判据是「再发布一版会不会带来任何可观察变化」，不是「字符串是否逐字相同」。两条都要满足：
 *
 * 1. **编辑器往返形态一致** —— 两边都先过 `parseThingModelRows()` +
 *    `buildThingModelDocument()`（这正是 `ThingModelDraft` 打开文档后回写的那条路径），
 *    这样键顺序、编辑器补出的空段落、以及网格把数值列写回数字这类差异不会被当成改动，
 *    否则「打开组件、点保存」每次都多出一个空版本。
 * 2. **原样语义也一致** —— 只剔掉服务端每次发布都会改写的顶层 `id`、补齐缺省字段、
 *    忽略键顺序。这一条防的是反向事故：编辑器的往返是有损的（例如手写 JSON 里的
 *    `minimum: "0"` 字符串会被网格归一掉），若只看第 1 条，用户改的是往返表达不了的内容，
 *    就会被判成「没改」而静默丢掉。宁可多发布一版，也不能吞掉用户的编辑。
 *
 * 数组保持有序（枚举取值顺序有意义）。任一边解析不了就返回 `false`：
 * 坏文档不能当成「没改」，否则刚打坏的内容会被静默丢掉。
 */
export function sameThingModelDocument(left: unknown, right: unknown): boolean {
  const canonicalLeft = canonicalModelDocument(left)
  const canonicalRight = canonicalModelDocument(right)
  if (canonicalLeft === undefined || canonicalRight === undefined) return false
  if (!jsonEquals(canonicalLeft, canonicalRight)) return false
  const semanticLeft = semanticModelDocument(left)
  const semanticRight = semanticModelDocument(right)
  if (semanticLeft === undefined || semanticRight === undefined) return false
  return jsonEquals(semanticLeft, semanticRight)
}

/** 文档 → 编辑器往返后的对象；空串、非对象、解析失败都返回 `undefined`。 */
function canonicalModelDocument(value: unknown): JsonObject | undefined {
  const trimmed = text(value).trim()
  if (trimmed === '') return undefined
  try {
    const rows = parseThingModelRows(trimmed, { lockKeys: true })
    const rebuilt: unknown = JSON.parse(buildThingModelDocument(rows))
    return isObject(rebuilt) ? normalizeModelDocument(rebuilt) : undefined
  } catch {
    return undefined
  }
}

/** 文档 → 原样对象（只做不改变语义的归一化）；空串、非对象、解析失败都返回 `undefined`。 */
function semanticModelDocument(value: unknown): JsonObject | undefined {
  const trimmed = text(value).trim()
  if (trimmed === '') return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return isObject(parsed) ? normalizeModelDocument(parsed) : undefined
  } catch {
    return undefined
  }
}

/**
 * 剔除发布时由服务端重写的顶层 `id`，并把缺省字段补成默认值。
 *
 * `properties` / `actions` / `events` 缺席与空对象同义：全仓消费方都按
 * `isRecord(definition.properties) ? … : {}` 读，编辑器回写时也总会补上这三个键。
 */
function normalizeModelDocument(document: JsonObject): JsonObject {
  const normalized: JsonObject = { ...document }
  delete normalized.id
  if (normalized['@context'] === undefined) normalized['@context'] = thingModelContext
  if (normalized['@type'] === undefined) normalized['@type'] = thingModelType
  if (normalized.title === undefined) normalized.title = ''
  if (normalized.description === undefined) normalized.description = ''
  for (const section of ['properties', 'actions', 'events']) {
    if (normalized[section] === undefined) normalized[section] = {}
  }
  return normalized
}

function jsonEquals(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => jsonEquals(item, right[index]))
  }
  if (!isObject(left) || !isObject(right)) return false
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) return false
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && jsonEquals(left[key], right[key]))
}
