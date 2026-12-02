/**
 * 请求日志的**脱敏**：把一段任意值折成「可以安全写进日志」的形状。
 *
 * ## 为什么脱敏必须是独立的一层，而不是在打日志那一行顺手做
 *
 * 访问日志的默认形态是「把整份 query / body 原样吐进 stdout」。本仓的登录、
 * 短信、邮件、OPC UA 凭据、数据库连接口令全走同一条 REST 链，于是默认形态会把
 * **口令、令牌、身份证号**逐字写进日志文件与集中式采集。这类事故有两个特征：
 * 它不报错，而且事后无法撤回 —— 已经落盘的那一份只能靠轮转慢慢过期。
 *
 * 所以脱敏的判据放在**写入之前**、且只此一份：`path` 里出现的键、`body` 里出现的键、
 * 请求头里出现的键，全部由 {@link redact} 一处决定。
 *
 * ## 三条边界（都带反例）
 *
 * 1. **按键名判，不按值判。** 值形状不可靠：`password` 是 `"1"` 与 `age` 是 `"1"`
 *    在类型上无差别。只有键名（以及少数已知的「一整个字符串就是一个秘密」的位置，
 *    例如 `authorization` 头）能表达意图。
 * 2. **宁可多遮。** `token` / `secret` / `password` / `credential` / `captcha` 一类
 *    子串命中即遮。多遮一次的代价是「日志里少一个可读字段」，漏遮一次的代价是
 *    「凭据进日志」。这条不对称是整份实现的取向。
 * 3. **长度与深度都要有界。** 一条 `POST /iot/device/import` 的 body 可能是几百 KB
 *    的数组；原样 `JSON.stringify` 进日志会让「一行一条」变成「一行几百 KB」，
 *    采集端按行切分时直接丢弃 —— 而丢弃的是**所有**请求，不只是这一条。
 *
 * ## 不做的事
 *
 * - 不解析二进制：`multipart` / `application/octet-stream` 的正文只在摘要里出现
 *   「多少字节」，见 {@link summarizeBody}。
 * - 不改原对象：`redact` 只读入参，返回**新**结构。改原值会让「日志打完之后业务看到
 *   的 body 是 `***`」成为一个只在打了日志才出现的缺陷。
 */

/** 遮罩的占位文本。选 `***` 而不是空串：空串与「字段确实是空的」同形。 */
export const REDACTED = "***"

/**
 * 键名命中即遮的子串（小写比较）。
 *
 * 只放**语义明确**的词：`authorization` / `cookie` 这类头名、`password` / `secret` /
 * `token` / `credential` 这类凭据名。不放 `id` / `name` / `key`：
 * `key` 在 SCADA 变量码、物模型键、字典键里是**业务标识**，遮掉它等于让日志失去
 * 定位能力，而它并不是秘密（它出现在 URL 与前端产物里）。
 */
const SENSITIVE_KEY_PARTS: readonly string[] = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "credential",
  "authorization",
  "cookie",
  "captcha",
  "privatekey",
  "private-key",
  "apikey",
  "api-key",
  "accesskey",
  "access-key",
]

/**
 * 键名**精确**命中即遮的词。
 *
 * 与子串表分开的理由：`pass` 这类短词做子串会连 `passenger` / `bypass` 一起遮，
 * 而 `pin` / `otp` / `sign` 在短名字段上是凭据（短信验证码、签名串）。
 */
const SENSITIVE_EXACT_KEYS: readonly string[] = ["pass", "pin", "otp", "sign", "signature"]

/** 一到三位的短键（`p` / `pw`）在旧协议里也当口令用过；只在精确命中时遮。 */
const SENSITIVE_SHORT_KEYS: readonly string[] = ["p", "pw", "ps"]

/** 单个值转成文本后的上限；超出保留前缀并标注原长。 */
const MAX_VALUE_CHARS = 256

/** 数组 / 对象最多展开的成员数；超出用 `…(+N)` 标注。 */
const MAX_COLLECTION_ITEMS = 50

/** 递归深度上限：超过就不再展开（畸形输入与自引用都在这条线上被截断）。 */
const MAX_DEPTH = 6

/** 键名是否是敏感键。 */
export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[_\s]/g, "-")
  if (SENSITIVE_EXACT_KEYS.includes(normalized) || SENSITIVE_SHORT_KEYS.includes(normalized)) {
    return true
  }
  const compact = normalized.replace(/-/g, "")
  return SENSITIVE_KEY_PARTS.some((part) => compact.includes(part.replace(/-/g, "")))
}

/**
 * 把任意值折成可安全落日志的形状。
 *
 * - 敏感键 → {@link REDACTED}（键保留，值被替换）；
 * - 字符串 → 截断到 {@link MAX_VALUE_CHARS}，`…(+N)` 标注被省略的字符数；
 * - 数组 / 对象 → 最多 {@link MAX_COLLECTION_ITEMS} 项，超出部分标注条数；
 * - 深度超过 {@link MAX_DEPTH} → `"…"`；
 * - `Error` → `{name, message}`（`stack` 不进日志：它带宿主机路径与依赖版本，
 *   属于**内部结构**，而请求日志的读者是「按端点看谁调了什么」）；
 * - `bigint` / `symbol` / 函数 → 可读的占位文本（`JSON.stringify` 对它们要么抛错
 *   要么静默丢键）。
 *
 * 输入是 `FormData` / `URLSearchParams` 时按键值对处理；`Uint8Array` 按字节数摘要，
 * 因为把二进制转成字符串再打出去既没有可读性，又可能带进任意控制字符。
 */
export function redact(value: unknown): unknown {
  return redactAt(value, 0)
}

function redactAt(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === "string") return truncate(value)
  if (typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "bigint") return `${value}n`
  if (typeof value === "symbol") return value.toString()
  if (typeof value === "function") return `[function ${value.name || "anonymous"}]`
  if (value instanceof Uint8Array) return `<${value.byteLength} bytes>`
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) return errorSummary(value)
  if (depth >= MAX_DEPTH) return "…"
  if (value instanceof URLSearchParams) return redactEntries(value.entries(), depth)
  if (value instanceof FormData) return redactEntries(value.entries(), depth)
  if (Array.isArray(value)) return redactList(value, depth)
  if (typeof value === "object") return redactRecord(value as Record<string, unknown>, depth)
  return String(value)
}

/** 一组 `[键, 值]`（`URLSearchParams` / `FormData` 的迭代结果）按同一条键判据处理。 */
function redactEntries(entries: Iterable<[string, unknown]>, depth: number): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  let count = 0
  for (const [key, value] of entries) {
    if (count >= MAX_COLLECTION_ITEMS) {
      result["…"] = "（其余条目已省略）"
      break
    }
    count += 1
    result[key] = isSensitiveKey(key) ? REDACTED : redactAt(value, depth + 1)
  }
  return result
}

function redactList(value: readonly unknown[], depth: number): unknown[] {
  const shown = value.slice(0, MAX_COLLECTION_ITEMS).map((item) => redactAt(item, depth + 1))
  const hidden = value.length - shown.length
  return hidden > 0 ? [...shown, `…(+${hidden})`] : shown
}

function redactRecord(value: Record<string, unknown>, depth: number): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  let count = 0
  for (const key of Object.keys(value)) {
    if (count >= MAX_COLLECTION_ITEMS) {
      result["…"] = "（其余字段已省略）"
      break
    }
    count += 1
    result[key] = isSensitiveKey(key) ? REDACTED : redactAt(value[key], depth + 1)
  }
  return result
}

function truncate(text: string): string {
  if (text.length <= MAX_VALUE_CHARS) return text
  return `${text.slice(0, MAX_VALUE_CHARS)}…(+${text.length - MAX_VALUE_CHARS})`
}

/** `Error` 的摘要：只留 `name` / `message`，`stack` 与自定义字段都不进日志。 */
function errorSummary(error: Error): Record<string, unknown> {
  return { name: error.name, message: truncate(error.message) }
}

/**
 * 请求体的**摘要**：`redact(解析后的 JSON)`，解析不了就给原始文本的脱敏截断。
 *
 * 为什么不直接把 `rawBody` 交给 {@link redact}：原文是一整条字符串，
 * `redact` 对字符串只做截断 —— **键名判据失效**，`{"password":"hunter2"}` 会被
 * 逐字打出去。所以这里先按 `content-type` 尝试 JSON 解析，解析成功才走对象那条路。
 *
 * 解析失败也**照样打**（脱敏后的）原文：旧协议里「客户端发了坏 JSON」正是最需要
 * 在日志里看到的东西，而那时没有键名可判 —— 这时依赖调用方给出的
 * `contentType` 判定「这不是 JSON，别打全文」，见 {@link isTextualContentType}。
 */
export function summarizeBody(
  rawBody: string | undefined,
  contentType: string | null,
): unknown {
  if (rawBody === undefined || rawBody.length === 0) return undefined
  if (isJsonContentType(contentType)) {
    try {
      return redact(JSON.parse(rawBody))
    } catch {
      // 坏 JSON：仍然交回脱敏后的原文，它是排查「谁发坏了」的唯一线索。
      return truncate(rawBody)
    }
  }
  // multipart / octet-stream：正文是字节流，逐字打出去既不可读也可能带控制字符，
  // 而「多少字节」加上 `content-type` 已经够定位问题。
  if (!isTextualContentType(contentType) && rawBody.length > 0) {
    return `<${byteLengthOf(rawBody)} bytes, ${contentType ?? "unknown content-type"}>`
  }
  return truncate(rawBody)
}

/** 按 UTF-8 计字节数：`string.length` 数的是 UTF-16 码元。 */
function byteLengthOf(text: string): number {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code < 0x1_0000) bytes += 3
    else bytes += 4
  }
  return bytes
}

/** `application/json` 与 `+json` 后缀（`application/td+json` 这类）。 */
export function isJsonContentType(contentType: string | null): boolean {
  const normalized = normalizeContentType(contentType)
  return normalized === "application/json" || normalized.endsWith("+json")
}

/** 可读文本：JSON / 表单 / 纯文本。其余（二进制）只给字节摘要。 */
export function isTextualContentType(contentType: string | null): boolean {
  const normalized = normalizeContentType(contentType)
  if (normalized.length === 0) return true
  return normalized === "application/json"
    || normalized.endsWith("+json")
    || normalized === "application/x-www-form-urlencoded"
    || normalized === "text/plain"
    || normalized.startsWith("text/")
}

/** 去掉 `;charset=…` 并把大小写归一。 */
function normalizeContentType(contentType: string | null): string {
  if (contentType === null) return ""
  const semicolon = contentType.indexOf(";")
  return (semicolon === -1 ? contentType : contentType.slice(0, semicolon)).trim().toLowerCase()
}

/**
 * 请求头白名单：只记「这一次请求走了哪条通道」，不记凭据与浏览器指纹。
 *
 * 为什么是白名单而不是「全打 + 遮几个」：头的集合由客户端决定，等于把日志格式的
 * 控制权交给调用方 —— 一个自定义头就能带进任意长、任意内容的值。
 *
 * 名单里每一项都对应一个**排查时真的会问**的问题：
 * 租户对不对（{@link TENANT_HEADER}）、是不是同源代理（`origin` / `referer`）、
 * 是不是二进制上传（`content-type`）、是不是 HEAD 重派（`content-length`）、
 * 是不是从哪个页面点进来的（`user-agent` 只留前若干字符）。
 */
export const LOGGED_HEADERS: readonly string[] = [
  "content-type",
  "content-length",
  "origin",
  "referer",
  "user-agent",
  "x-request-id",
  "x-forwarded-for",
  // 租户头必须在名单里，否则上面那句「租户对不对」在日志里根本无从核对：旧协议
  // 的 `visit-tenant-id` 是**跨租户代访问**的唯一入口，越权排障全靠这一格。
  // 它不敏感（一个租户号），而缺了它的代价是「同一个用户在两套租户下的请求
  // 在日志里同形」。注意：`loggedHeaders` 记的是**客户端发来的**值，
  // 与处理器实际使用的 `context.tenantId` 是两个事实，两者不一致本身就是要查的东西。
  "tenant-id",
  "visit-tenant-id",
]

/**
 * 抽出要记的请求头。
 *
 * `x-forwarded-for` 与 `user-agent` 额外截断：前者可能是整条代理链，
 * 后者在真实浏览器里通常 100+ 字符（排查只关心「是不是我们的前端」）。
 */
export function loggedHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {}
  for (const name of LOGGED_HEADERS) {
    const value = headers.get(name)
    if (value === null || value.length === 0) continue
    result[name] = truncate(value)
  }
  return result
}
