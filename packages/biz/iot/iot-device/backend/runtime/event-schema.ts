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
  try {
    schema = JSON.parse(schemaText)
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
  if (validate(data)) return
  const details = (validate.errors ?? []).slice(0, 20).map(formatError).join('；')
  throw new EventSchemaError(eventKey, details || '数据不符合 schema')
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
