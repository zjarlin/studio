/**
 * 物模型事件 `data`  schema 校验：Kotlin `ThingModels.validateValue()` 的 TS 对应物。
 *
 * 旧实现（`EventObservation.kt`）在每条事件 publish 前执行
 * `definition.outputSchema?.let { ThingModels.validateValue(it, data) }`。
 * `ThingModels.parse()` 对事件取的是 `events.<key>.data` 这一小段 schema，而不是整份
 * 物模型文档。因此这里只接收 `data` schema 的 JSON 文本，并把它交给 JSON Schema
 * Draft 7 校验器。
 *
 * 三处刻意的边界：
 *
 * - **schema 缺失时不报错**：物模型允许事件只写标题，`data` 是可选的。旧 Kotlin 的
 *   `?.let` 同样放行；新增校验不能把「没写 schema」变成「事件全部失败」。
 * - **schema 本身非法时不抛到事件循环外**：配置错误属于部署期问题，采集 worker 里
 *   继续检查只会每来一条事件抛一次。这里会抛 `EventSchemaError`，调用方负责记录并
 *   跳过该条事件；运行期不缓存编译失败的结果之外的任何状态。
 * - **错误消息取前 20 条**：与旧实现的 `errors.take(20).joinToString("；")` 对齐，
 *   消息里的路径格式也保持 `instanceLocation: message`。
 *
 * 校验器用 `ajv` 的 Draft 7 默认配置，与旧实现的
 * `SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_7)` 同口径。
 */
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { exactIntegerTextAt, parseJsonWithNumberSources, type NumberSources } from '@zjarlin/json-kit/shared'

/** 事件数据不符合其 `data` schema 时抛出；区别于数据库/协议异常。 */
export class EventSchemaError extends Error {
  constructor(readonly eventKey: string, readonly details: string) {
    super(`事件 ${eventKey} 的数据不符合物模型 schema：${details}`)
    this.name = 'EventSchemaError'
  }
}

// 物模型由前端编辑器生成，可能带有 `x-*` 扩展（`x-editor` / `x-dict-type` /
// `x-mapping-modes` 等），这类扩展不应让整条事件失败。Ajv 6 默认就不认识未知关键字；
// Ajv 8 起 `strict` 默认是 `true`（`strictSchema` 会直接 `compile()` 抛
// `strict mode: unknown keyword`），所以这里必须显式关掉：
//
// - `strict: false` 一次性关掉 strictSchema / strictTypes / strictTuples 等全套 ——
//   Ajv 6 没有这些概念，关掉才是与旧实现「同一份 schema 同一种判定」。
// - `logger: false`：`strict: false` 下未知 `format` 会打一条警告再当放行，
//   逐条事件编译会刷屏；未知 format 的处理口径见下方 `addFormats` 注释。
// - `addFormats`：Ajv 6 内置 `date-time` / `date` / `email` 等格式校验，Ajv 8 拆成了
//   独立包，不装的话 `format` 关键字会被静默忽略（旧实现会真的报错）。
// - `draft-07` 仍是 Ajv 8 的默认方言，与旧实现 `SpecificationVersion.DRAFT_7` 同口径。
const ajv = new Ajv({
  // 与旧实现一样收集全部错误，便于一次看到结构上的多处问题。
  allErrors: true,
  strict: false,
  logger: false,
})
addFormats(ajv)

/**
 * 校验一条事件数据。
 *
 * `schemaText` 是 `PlanInteraction.schema` 里的 `data` 原文；为空或 `{}` 时放行。
 * `data` 是已经是 JSON 值的对象，不是字符串本体。
 */
export function validateEventData(eventKey: string, schemaText: string | null | undefined, data: unknown): void {
  if (schemaText === null || schemaText === undefined || schemaText.trim() === '') return
  let schema: unknown
  let schemaSources: NumberSources
  try {
    // schema 与事件数据都要保留数字 token 的原始文本。Ajv 只认 `number`，会把
    // 超过安全整数范围的边界折成附近的值；这里用同一次解析产生的原文索引补齐精确比较。
    const parsed = parseJsonWithNumberSources(schemaText)
    schema = parsed.value
    schemaSources = parsed.sources
  } catch {
    throw new EventSchemaError(eventKey, '事件 data schema 不是合法 JSON')
  }
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new EventSchemaError(eventKey, '事件 data schema 必须是 JSON 对象')
  }
  let validate
  try {
    validate = ajv.compile(schema as object)
  } catch (error) {
    throw new EventSchemaError(eventKey, `事件 data schema 无效：${errorMessage(error)}`)
  }
  const exact = exactIntegerSchemaCheck(schema as Record<string, unknown>, data, schemaSources)
  if (validate(data)) {
    if (exact.failure === undefined) return
    throw new EventSchemaError(eventKey, exact.failure)
  }
  if (exact.failure === undefined && exact.unsafePaths.size > 0
    && numericExactOverride(validate.errors ?? [], exact.unsafePaths)) {
    // Ajv 仅因把不安全整数折成同一 double 而拒绝：精确比较已确认它满足边界，
    // 不能让舍入误差把合法值判成非法。
    return
  }
  const details = (validate.errors ?? []).slice(0, 20).map(formatError).join('；')
  const exactDetails = exact.failure === undefined ? '' : `${exact.failure}；`
  throw new EventSchemaError(eventKey, `${exactDetails}${details || '数据不符合 schema'}`)
}

/** 精确比较结果：失败原因，以及确实由原文裁决过的实例路径。 */
interface ExactIntegerCheck {
  readonly failure?: string
  readonly unsafePaths: ReadonlySet<string>
}

/**
 * Ajv 的拒绝是否全部来自数值比较关键字，且对应实例路径确实做过精确比较。
 *
 * 只按关键字放行会扩大范围：一个安全整数被 `maximum` 合法拒绝时也会被误覆盖。
 * 因此每条数值错误都必须落在本次精确检查登记过的不安全整数路径上。
 */
function numericExactOverride(
  errors: readonly { readonly keyword?: string; readonly instancePath?: string; readonly dataPath?: string }[],
  unsafePaths: ReadonlySet<string>,
): boolean {
  const numericKeywords = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'const', 'enum'])
  return errors.length > 0 && errors.every((error) => {
    if (!numericKeywords.has(error.keyword ?? '')) return false
    const pointer = normalizeErrorPath(error.instancePath ?? error.dataPath)
    return unsafePaths.has(pointer)
  })
}

/**
 * Ajv 之后补做「不安全整数字面量」的精确比较。
 *
 * 载荷通常由 `parseJsonPreservingIntegers()` 解析，原文通过父容器和槽位旁的旁表
 * 保存；普通 JSON.parse 传入的数据没有旁表，就只退回 Ajv 的结果。schema 一侧的
 * 原文来自本函数自己的 `parseJsonWithNumberSources()`。
 */
function exactIntegerSchemaCheck(
  schema: Record<string, unknown>,
  data: unknown,
  schemaSources: NumberSources,
): ExactIntegerCheck {
  return exactIntegerNodeCheck(schema, data, schemaSources, data, [])
}

function exactIntegerNodeCheck(
  schema: unknown,
  data: unknown,
  schemaSources: NumberSources,
  dataRoot: unknown,
  path: readonly string[],
): ExactIntegerCheck {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    return { unsafePaths: new Set() }
  }
  const node = schema as Record<string, unknown>
  const dataPath = path.length === 0 ? '/' : `/${path.map(escapeJsonPointer).join('/')}`
  const dataParent = parentAtPath(dataRoot, path)
  const dataSlot = path.at(-1)
  const exactData = dataParent === undefined || dataSlot === undefined
    ? undefined
    : exactIntegerTextAt(dataParent, dataSlot)
  const unsafePaths = new Set<string>()

  if (exactData !== undefined && !Number.isSafeInteger(data)) {
    const numericFailure = exactNumericFailure(node, schemaSources, exactData, dataPath)
    if (numericFailure !== undefined) {
      unsafePaths.add(dataPath)
      return { failure: numericFailure, unsafePaths }
    }
    if (hasExactNumericKeyword(node, schemaSources)) unsafePaths.add(dataPath)
  }

  if (Array.isArray(node.allOf)) {
    for (const [index, child] of node.allOf.entries()) {
      const result = exactIntegerNodeCheck(child, data, schemaSources, dataRoot, path)
      mergeUnsafePaths(unsafePaths, result.unsafePaths)
      if (result.failure !== undefined) return { failure: `${result.failure} (allOf/${index})`, unsafePaths }
    }
  }
  if (Array.isArray(node.anyOf)) {
    const failures = node.anyOf.map((child) => exactIntegerNodeCheck(child, data, schemaSources, dataRoot, path))
    for (const result of failures) mergeUnsafePaths(unsafePaths, result.unsafePaths)
    if (failures.every((result) => result.failure !== undefined)) {
      return { failure: `${dataPath}: must match a schema in anyOf`, unsafePaths }
    }
  }
  if (Array.isArray(node.oneOf)) {
    const results = node.oneOf.map((child) => exactIntegerNodeCheck(child, data, schemaSources, dataRoot, path))
    for (const result of results) mergeUnsafePaths(unsafePaths, result.unsafePaths)
    if (results.filter((result) => result.failure === undefined).length !== 1) {
      return { failure: `${dataPath}: must match exactly one schema in oneOf`, unsafePaths }
    }
  }
  if (isJsonObjectSchema(node.not)) {
    const result = exactIntegerNodeCheck(node.not, data, schemaSources, dataRoot, path)
    mergeUnsafePaths(unsafePaths, result.unsafePaths)
    if (result.failure === undefined) {
      return { failure: `${dataPath}: must NOT be valid`, unsafePaths }
    }
  }
  const properties = node.properties
  if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)
    && data !== null && typeof data === 'object' && !Array.isArray(data)) {
    for (const [key, child] of Object.entries(properties as Record<string, unknown>)) {
      if (!Object.hasOwn(data, key)) continue
      const result = exactIntegerNodeCheck(
        child,
        (data as Record<string, unknown>)[key],
        schemaSources,
        dataRoot,
        [...path, key],
      )
      mergeUnsafePaths(unsafePaths, result.unsafePaths)
      if (result.failure !== undefined) return { failure: result.failure, unsafePaths }
    }
  }
  if (Array.isArray(data) && node.items !== null && typeof node.items === 'object' && !Array.isArray(node.items)) {
    for (const [index, item] of data.entries()) {
      const result = exactIntegerNodeCheck(node.items, item, schemaSources, dataRoot, [...path, String(index)])
      mergeUnsafePaths(unsafePaths, result.unsafePaths)
      if (result.failure !== undefined) return { failure: result.failure, unsafePaths }
    }
  }
  return { unsafePaths }
}

/** 对当前字段做所有可精确表达的数值关键字比较。 */
function exactNumericFailure(
  node: Record<string, unknown>,
  schemaSources: NumberSources,
  exactData: string,
  dataPath: string,
): string | undefined {
  const sources = schemaSources.slots.get(node)
  for (const keyword of ['minimum', 'maximum'] as const) {
    const boundary = sources?.get(keyword)
    if (boundary === undefined || !isIntegerToken(boundary)) continue
    const comparison = compareDecimal(exactData, boundary)
    if (keyword === 'minimum' && comparison < 0) return `${dataPath}: must be >= ${boundary}`
    if (keyword === 'maximum' && comparison > 0) return `${dataPath}: must be <= ${boundary}`
  }
  for (const keyword of ['exclusiveMinimum', 'exclusiveMaximum'] as const) {
    const boundary = sources?.get(keyword)
    if (boundary === undefined || !isIntegerToken(boundary)) continue
    const comparison = compareDecimal(exactData, boundary)
    if (keyword === 'exclusiveMinimum' && comparison <= 0) return `${dataPath}: must be > ${boundary}`
    if (keyword === 'exclusiveMaximum' && comparison >= 0) return `${dataPath}: must be < ${boundary}`
  }
  const exactConst = sources?.get('const')
  if (exactConst !== undefined && isIntegerToken(exactConst)) {
    if (compareDecimal(exactData, exactConst) !== 0) {
      return `${dataPath}: must be equal to constant ${exactConst}`
    }
  }
  if (Array.isArray(node.enum)) {
    const enumTexts = node.enum.flatMap((_value, index) => {
      const text = schemaSources.slots.get(node.enum as object[])?.get(String(index))
      return text !== undefined && isIntegerToken(text) ? [text] : []
    })
    // 非整数字面量仍由 Ajv 判定；这里只补它无法区分的同值浮点边界。
    // 枚举可以混有字符串或其他类型，只要存在一个整数候选就必须拿它的原文比较，
    // 不能因为整组不是纯整数而放弃，否则相邻的 19 位整数会因舍成同一 double 被放行。
    if (enumTexts.length > 0 && enumTexts.every((text) => compareDecimal(exactData, text) !== 0)) {
      return `${dataPath}: must be equal to one of the allowed values`
    }
  }
  return undefined
}

/** 该 schema 节点是否含至少一个由本模块精确裁决的数值关键字。 */
function hasExactNumericKeyword(node: Record<string, unknown>, schemaSources: NumberSources): boolean {
  const sources = schemaSources.slots.get(node)
  if (sources === undefined) return false
  for (const keyword of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'const']) {
    const text = sources.get(keyword)
    if (text !== undefined && isIntegerToken(text)) return true
  }
  if (!Array.isArray(node.enum)) return false
  return node.enum.some((_value, index) => {
    const text = sources.get(String(index))
    return text !== undefined && isIntegerToken(text)
  })
}

function mergeUnsafePaths(target: Set<string>, source: ReadonlySet<string>): void {
  for (const path of source) target.add(path)
}

function isIntegerToken(text: string): boolean {
  return /^-?\d+$/.test(text)
}

function normalizeErrorPath(path: string | undefined): string {
  if (path === undefined || path === '') return '/'
  return path.startsWith('/') ? path : `/${path.replace(/^\./, '').replace(/\./g, '/')}`
}

function isJsonObjectSchema(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parentAtPath(root: unknown, path: readonly string[]): unknown {
  let cursor = root
  for (const token of path.slice(0, -1)) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = (cursor as Record<string, unknown>)[token]
  }
  return path.length === 0 ? undefined : cursor
}

function compareDecimal(left: string, right: string): number {
  const leftNegative = left.startsWith('-')
  const rightNegative = right.startsWith('-')
  if (leftNegative !== rightNegative) return leftNegative ? -1 : 1
  const leftDigits = leftNegative ? left.slice(1) : left
  const rightDigits = rightNegative ? right.slice(1) : right
  const leftTrimmed = leftDigits.replace(/^0+/, '') || '0'
  const rightTrimmed = rightDigits.replace(/^0+/, '') || '0'
  let magnitude: number
  if (leftTrimmed.length !== rightTrimmed.length) magnitude = leftTrimmed.length < rightTrimmed.length ? -1 : 1
  else magnitude = leftTrimmed < rightTrimmed ? -1 : leftTrimmed > rightTrimmed ? 1 : 0
  return leftNegative ? -magnitude : magnitude
}

function escapeJsonPointer(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1')
}

/** Ajv 错误对象的路径与消息，保持旧实现的 `instanceLocation: message` 形状。 */
function formatError(error: { readonly dataPath?: string; readonly instancePath?: string; readonly message?: string }): string {
  // ajv 6 用 `dataPath`（`/code`），ajv 8 改用 `instancePath`；两者语义相同。
  const raw = error.instancePath ?? error.dataPath ?? ''
  // ajv 6 的 `dataPath` 以 `.code` 给出，旧实现（networknt）给出 `/code`；
  // 统一翻成 JSON Pointer 形状，避免同一个 schema 换版本后日志格式漂移。
  const pointer = raw.replace(/^\./, '/').replace(/\./g, '/')
  const path = pointer === '' ? '/' : pointer
  return `${path}: ${error.message ?? '不符合 schema'}`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
