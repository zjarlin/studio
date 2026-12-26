/**
 * JSON 数字原文保真。
 * 解析结果形状不变。超出安全整数的整数字面量原文记在父容器旁表上。
 * 标记只认原型为 `null` 且带 `rawJSON` 字符串键的对象。
 */

const integerTextTable = new WeakMap<object, Map<string, string>>()

function sourceText(context: unknown): string | undefined {
  if (typeof context !== "object" || context === null) return undefined
  if (!("source" in context)) return undefined
  const source = context.source
  return typeof source === "string" ? source : undefined
}

/** 把一段合法的 JSON 数字原文包成保真标记。运行期没有 `JSON.rawJSON` 时返回 `null`。 */
export function rawJsonNumber(text: string): unknown | null {
  const host: object = JSON
  if (!("rawJSON" in host)) return null
  const factory = host.rawJSON
  if (typeof factory !== "function") return null
  return factory(text)
}

/** 保真数字标记还原成原文。普通业务对象带同名键不算。 */
export function jsonTokenText(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined
  if (Object.getPrototypeOf(value) !== null) return undefined
  if (!("rawJSON" in value)) return undefined
  const raw = value.rawJSON
  return typeof raw === "string" ? raw : undefined
}

let sourceAvailability: boolean | undefined

function integerTextFidelityAvailable(): boolean {
  if (sourceAvailability !== undefined) return sourceAvailability
  let seen: string | undefined
  const probe = (_key: string, node: unknown, context?: unknown): unknown => {
    if (typeof node === "number") seen = sourceText(context)
    return node
  }
  try {
    JSON.parse("-1", probe)
    sourceAvailability = typeof seen === "string"
  } catch {
    sourceAvailability = false
  }
  return sourceAvailability
}

function rememberUnsafeInteger(parent: object, slot: string, source: string, node: number): void {
  if (Number.isSafeInteger(node) || !/^-?\d+$/.test(source)) return
  let slots = integerTextTable.get(parent)
  if (slots === undefined) {
    slots = new Map()
    integerTextTable.set(parent, slots)
  }
  slots.set(slot, source)
}

/** 解析 JSON。不安全整数字面量的原文记在父容器旁表，值本身仍是舍入后的 number。 */
export function parseJsonPreservingIntegers(text: string): unknown {
  if (!integerTextFidelityAvailable()) return JSON.parse(text)
  return JSON.parse(text, function reviver(this: unknown, key: string, node: unknown, context?: unknown): unknown {
    if (typeof node !== "number") return node
    const source = sourceText(context)
    if (source === undefined) return node
    if (this === null || typeof this !== "object") return node
    rememberUnsafeInteger(this, key, source, node)
    return node
  })
}

/** 解析 JSON。只把超出安全整数的整数 token 换成保真标记，其余保持普通 number。 */
export function parseJsonPreservingUnsafeIntegers(text: string): unknown {
  return JSON.parse(text, function reviver(_key: string, node: unknown, context?: unknown): unknown {
    if (typeof node !== "number") return node
    const source = sourceText(context)
    if (source === undefined) return node
    if (!/^-?\d+$/.test(source) || Number.isSafeInteger(node)) return node
    return rawJsonNumber(source) ?? node
  })
}

/** 把源容器某个槽位的整数原文复制到目标容器的同一槽位。 */
export function copyIntegerText(source: unknown, target: object, slot: string | number): void {
  if (source === null || typeof source !== "object") return
  const original = integerTextTable.get(source)?.get(String(slot))
  if (original === undefined) return
  let slots = integerTextTable.get(target)
  if (slots === undefined) {
    slots = new Map()
    integerTextTable.set(target, slots)
  }
  slots.set(String(slot), original)
}

function rawJsonAvailable(): boolean {
  const host: object = JSON
  if (!("rawJSON" in host)) return false
  return typeof host.rawJSON === "function"
}

/** 把旁表里的整数原文写回 JSON 文本。没有保真能力时退回普通 `JSON.stringify`。 */
export function stringifyJsonPreservingIntegers(value: unknown): string {
  if (!rawJsonAvailable() || !integerTextFidelityAvailable()) {
    return JSON.stringify(value) ?? "null"
  }
  const text = JSON.stringify(value, function replacer(this: unknown, key: string, node: unknown): unknown {
    if (typeof node !== "number" || Number.isSafeInteger(node)) return node
    if (this === null || typeof this !== "object") return node
    const original = integerTextTable.get(this)?.get(key)
    if (original === undefined || JSON.stringify(node) === original) return node
    return rawJsonNumber(original) ?? node
  })
  return text ?? "null"
}
