import type { LogFields, LogLevel, LogRecord } from "./types.ts"

/**
 * 「一条日志里由出口自己决定、调用方不许覆盖」的键。
 *
 * 这些键是采集端的分档依据：`level` 决定进哪个索引，`message` 是检索时人眼扫的那一列，
 * `at` 是排序与 TTL 的唯一依据。调用方传同名字段时**静默覆盖**过一次（旧实现把
 * `fields` 展开在固定键之后），症状是日志被分到错档、或时间戳停在几小时前，
 * 而两边都不报错 —— 所以这里显式按保留字剔除。
 */
const RESERVED_KEYS: readonly string[] = ["at", "level", "message"]

/** 递归归一的最大深度。超过就写成占位符，而不是继续展开。 */
const MAX_DEPTH = 8

/** 循环引用的占位符。写成字符串而不是 `undefined`：后者会被 JSON 直接丢掉。 */
const CIRCULAR = "[Circular]"

/**
 * 把任意值归一成「一定能序列化」的形状。
 *
 * 三件事是日志出口必须自己兜住的，不能指望调用方：
 *
 * - `BigInt`：`JSON.stringify` 直接抛 `TypeError`。19 位业务主键在日志里必须保持原文，
 *   转成 `Number` 会静默变成另一个值，所以统一转成十进制字符串。
 * - 循环引用：`JSON.stringify` 同样抛错。日志是排障的最后一道防线，让它把采集循环
 *   或启动路径带走是不可接受的 —— 环上换成占位符继续走。
 * - `Error`：`JSON.stringify(new Error('x'))` 得到 `{}`。这里展开成 `name` / `message`，
 *   有栈时带上 `stack`（顶层错误另有 {@link errorFieldsOf} 的固定四件套）。
 *
 * `Map` / `Set` 转成数组：否则它们序列化成 `{}`，字段名在日志里还会出现但值是空的。
 */
export function safeLogValue(value: unknown, depth = 0, ancestors: readonly object[] = []): unknown {
  if (value === null) return null
  switch (typeof value) {
    case "string":
    case "number":
    case "boolean":
      return value
    case "bigint":
      return value.toString()
    case "undefined":
      return undefined
    case "symbol":
      return String(value)
    case "function":
      return `[Function ${value.name || "anonymous"}]`
    default:
      break
  }

  const object = value as object
  if (ancestors.includes(object)) return CIRCULAR
  if (depth >= MAX_DEPTH) return "[MaxDepth]"

  if (object instanceof Date) return object.toISOString()
  if (object instanceof Error) return errorShapeOf(object)
  if (Array.isArray(object)) {
    const next = [...ancestors, object]
    return object.map((item) => safeLogValue(item, depth + 1, next))
  }
  if (object instanceof Map) {
    const next = [...ancestors, object]
    return [...object.entries()].map(([key, item]) => [safeLogValue(key, depth + 1, next), safeLogValue(item, depth + 1, next)])
  }
  if (object instanceof Set) {
    const next = [...ancestors, object]
    return [...object].map((item) => safeLogValue(item, depth + 1, next))
  }

  const next = [...ancestors, object]
  const output: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(object)) {
    // `undefined` 的顶层字段会被 `JSON.stringify` 丢掉，这里提前丢，
    // 保证「打印出来的对象」与「落盘的 JSON」是同一份形状。
    if (item === undefined) continue
    output[key] = safeLogValue(item, depth + 1, next)
  }
  return output
}

/**
 * 一个错误的固定四件套，键名就是启动失败日志一直在用的那四个。
 *
 * `errorName` 对非 `Error` 取 `typeof`（`"string"` / `"object"`），`errorCode`
 * 只接受字符串或数字 —— 这两条是为了让「`TypeError` 打出来只有一个词、什么都看不出」
 * 不会重演：名字没有信息量时，至少栈与原始消息还在。
 */
export function errorFieldsOf(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    const fields: Record<string, unknown> = { errorName: typeof error, errorMessage: String(error) }
    // 非 `Error` 的抛出席里也可能挂 `code`：驱动与 Bun 的若干内部错误就是普通对象。
    // 漏掉它，`errorCode` 只在真正的 `Error` 上出现，同一类失败换一个来源就没有码可查。
    if (error !== null && typeof error === "object") {
      const code = errorCodeOf(error)
      if (code !== undefined) fields.errorCode = code
    }
    return fields
  }
  const fields: Record<string, unknown> = {
    errorName: error.name,
    errorMessage: error.message,
  }
  const code = errorCodeOf(error)
  if (code !== undefined) fields.errorCode = code
  if (error.stack !== undefined && error.stack.length > 0) fields.errorStack = error.stack
  return fields
}

function errorCodeOf(error: object): string | undefined {
  if (!("code" in error)) return undefined
  const code = (error as { code?: unknown }).code
  if (typeof code === "string" || typeof code === "number") return String(code)
  return undefined
}

function errorShapeOf(error: Error): Record<string, unknown> {
  const shape: Record<string, unknown> = { name: error.name, message: error.message }
  if (typeof error.stack === "string" && error.stack.length > 0) shape.stack = error.stack
  const code = errorCodeOf(error)
  if (code !== undefined) shape.code = code
  return shape
}

/**
 * 调用方字段 → 可安全落点的一份新对象。
 *
 * 两个落点（NDJSON / console）都走这里，所以「保留字被剔除、`undefined` 被丢弃、
 * 值已归一」这三条在浏览器与服务器上是同一个结论 —— 否则同一次调用在运维面板里
 * 能按 `level` 分档、在 DevTools 里却多出一个冒名的 `level` 字段。
 *
 * 返回的是**新对象**，不改入参；调用方传来的对象可以安全复用。
 */
export function normalizeLogFields(fields: LogFields | undefined): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  if (fields === undefined) return output
  for (const [key, value] of Object.entries(fields)) {
    if (RESERVED_KEYS.includes(key)) continue
    if (value === undefined) continue
    output[key] = safeLogValue(value)
  }
  return output
}

/**
 * 组装一条日志：固定键在前、调用方字段在后，保留字已剔除。
 *
 * 顺序不能反：`...fields` 展开在固定键之后正是旧实现的缺陷来源（调用方传 `level`
 * 就能改写分档）。这里靠 {@link normalizeLogFields} 剔除，而不是靠展开顺序碰运气 ——
 * 顺序只在「键不存在时」才是保证。
 */
export function toLogRecord(
  level: LogLevel,
  message: string,
  fields: LogFields | undefined,
  at: string,
): LogRecord {
  return { at, level, message, ...normalizeLogFields(fields) } as LogRecord
}
