import { platformError } from '@zjarlin/platform-http-contract/shared'

/**
 * `/infra/file` 的入参读取。
 *
 * 只放「本模块独有的判据」；能复用的（`请求参数 X 不能为空` / `格式错误` 的
 * 那两条翻译）一律走 `@zjarlin/system-api/backend` 的 `legacySingleParameter` /
 * `legacyIdentifier` —— 文案是用户可见的契约，两处各写一遍必然漂移。
 */

/** Kotlin `FileUploadSupport.MAX_FILE_SIZE_BYTES`：`Int.MAX_VALUE`。 */
export const MAX_FILE_SIZE_BYTES = 2_147_483_647

const INTEGER_PATTERN = /^[+-]?\d+$/
const LONG_MIN = -9223372036854775808n
const LONG_MAX = 9223372036854775807n

/**
 * Ktor 委托参数失败时的**原始**异常消息。
 *
 * 与 HTTP 响应的中文文案是**两套**：响应走平台的 `ValidationException` 翻译表，
 * 而 `progress.fail(uploadId, totalBytes, uploadedBytes, e.message)` 存的是
 * `e.message` —— 也就是 Ktor 自己的英文原文。实测（`/infra/file/upload-progress`
 * 查回来）三条：
 *
 * ```text
 * 键缺失        Request parameter name is missing
 * 重复键        Request parameter name couldn't be parsed/converted to String
 * 布尔重复键    Request parameter keepOriginalName couldn't be parsed/converted to Boolean
 * ```
 *
 * 前端按这一列做断言就会看到英文 —— 所以不能拿中文文案去凑，必须原样复刻。
 */
export type ParameterValueType = 'String' | 'Long' | 'Boolean'

export function missingParameterMessage(name: string): string {
  return `Request parameter ${name} is missing`
}

export function unconvertibleParameterMessage(name: string, type: ParameterValueType): string {
  return `Request parameter ${name} couldn't be parsed/converted to ${type}`
}

/**
 * 挂一条「Kotlin 原始消息」到 platformError 上。
 *
 * 只用于写进度记录（`progress.fail` 的第四个参数），**不影响** HTTP 响应 ——
 * 响应仍然用中文文案。取名 `legacyParameterMessage` 而不是塞进 `message`：
 * 后者会改变 `instanceof Error` 的 `message`，而路由层的信封读的就是它。
 */
function withLegacyMessage(error: Error, legacy: string): Error {
  return Object.assign(error, { legacyParameterMessage: legacy })
}

/** 取 {@link withLegacyMessage} 挂上的那条消息；没有就用 `message` 兜底。 */
export function legacyParameterMessageOf(error: unknown): string | null {
  if (!(error instanceof Error)) return null
  const legacy = (error as Error & { legacyParameterMessage?: unknown }).legacyParameterMessage
  return typeof legacy === 'string' ? legacy : error.message
}

/**
 * 读一个「委托参数」：没有就是 `null`，重复键是 400。
 *
 * 判据与 `system-api` 的 `legacySingleParameter` 逐字相同（Ktor 的委托参数对重复键
 * 抛 `ParameterConversionException` → `请求参数 <name> 格式错误`）。这里不 import 它
 * 而是重写一遍，是为了让本文件对入参的**成对约定**（`?name=` 空串合法、键缺失才
 * 400）能在一处读完；真正的文案仍取自 `platformError('validation', …)` 的同一条翻译。
 *
 * `type` 只用于拼那条**原始**消息（`String` / `Long` / `Boolean`），中文文案里不出现它。
 */
function singleValueOf(
  query: URLSearchParams,
  name: string,
  type: ParameterValueType = 'String',
): string | null {
  const values = query.getAll(name)
  if (values.length === 0) return null
  if (values.length > 1) {
    throw withLegacyMessage(
      platformError('validation', `请求参数 ${name} 格式错误`),
      unconvertibleParameterMessage(name, type),
    )
  }
  return values[0] ?? null
}

/**
 * 必填的文本查询参数。
 *
 * 三种情况分开（JVM `f12.py` 实测）：
 *
 * | 请求 | JVM |
 * | --- | --- |
 * | 完全没有这个键 | 400 `请求参数 <name> 不能为空` |
 * | `?name=`（空串） | **合法**（`name` 空 → 文件名退化成 uuid） |
 * | `?name=a&name=b`（重复键） | 400 `请求参数 <name> 格式错误` |
 *
 * 所以「必填」在这里的意思是**键必须出现**，而不是「值必须非空」。空值的语义
 * 交给下游（`normalizeFileName` 对空串给 uuid）；在这一层就拒掉空串会让
 * `?name=` 从 200 变成 400，而 JVM 是 200（实测返回了正常的上传结果）。
 */
export function requiredTextOf(query: URLSearchParams, name: string): string {
  const value = singleValueOf(query, name)
  if (value === null) {
    throw withLegacyMessage(
      platformError('validation', `请求参数 ${name} 不能为空`),
      missingParameterMessage(name),
    )
  }
  return value
}

/**
 * 必填的布尔查询参数（`?keepOriginalName=`）。
 *
 * 与 {@link lenientBooleanOf} 的区别只在**失败**时：Ktor 的 `Boolean` 委托转换
 * 对重复键抛 `Request parameter … couldn't be parsed/converted to Boolean`
 * （实测原文就是 `Boolean`，不是 `String`），所以原始消息要按布尔拼。
 *
 * 值本身仍走 `lenientBooleanOf` 的**宽松**判据（只认 `"true"`）—— 那是另一条
 * 实测结论（`?keepOriginalName=maybe` 在 JVM 上是正常上传），两条不矛盾：
 * 「值不合法」不抛，只有「键重复」抛。
 */
export function requiredBooleanOf(query: URLSearchParams, name: string): boolean {
  return lenientBooleanOf(singleValueOf(query, name, 'Boolean'))
}

/** 可选文本查询参数：键缺失是 `null`，空串原样返回，重复键仍是 400。 */
export function optionalTextOf(query: URLSearchParams, name: string): string | null {
  return singleValueOf(query, name)
}

/**
 * 必填的 64 位整数查询参数（`?size=`）。
 *
 * 判据按 **int64** 而不是 int32：Kotlin 侧 `val size: Long`，先由 Ktor 判「是不是
 * 一个 long」，再进 `validateFileContentLength()` 判范围。两级判定的**文案不同**，
 * 所以不能合并成一次校验：
 *
 * | 请求 | JVM（`f12.py`） |
 * | --- | --- |
 * | `?size=abc` | 400 `请求参数 size 格式错误` |
 * | `?size=2147483648`（越 int32、在 int64 内） | 400 `文件大小不能超过 2147483647 字节` |
 * | `?size=9223372036854775808`（越 int64） | 400 `请求参数 size 格式错误` |
 * | `?size=0` / `?size=-1` | 400 `文件内容不能为空` |
 *
 * 第二条最容易错：把范围校验和格式校验合成一条，会让 `2147483648` 从
 * 「文件太大」变成「参数格式错误」，前端按文案分支的地方就误导用户去改参数格式。
 */
export function requiredLongOf(query: URLSearchParams, name: string): bigint {
  // 重复键在 `singleValueOf` 里就抛了，且已经挂上 `Long` 的原始消息。
  const value = singleValueOf(query, name, 'Long')
  if (value === null) {
    throw withLegacyMessage(
      platformError('validation', `请求参数 ${name} 不能为空`),
      missingParameterMessage(name),
    )
  }
  if (!INTEGER_PATTERN.test(value)) {
    throw withLegacyMessage(
      platformError('validation', `请求参数 ${name} 格式错误`),
      unconvertibleParameterMessage(name, 'Long'),
    )
  }
  const parsed = BigInt(value)
  if (parsed < LONG_MIN || parsed > LONG_MAX) {
    throw withLegacyMessage(
      platformError('validation', `请求参数 ${name} 格式错误`),
      unconvertibleParameterMessage(name, 'Long'),
    )
  }
  return parsed
}

/**
 * 查询串里的布尔（`?keepOriginalName=`）。
 *
 * **宽松**：只有 `"true"` 是真，其余一律假 —— 包括 `"maybe"` 这种非法值。
 * 这不是猜的：JVM 上 `?keepOriginalName=maybe` 返回了正常的上传结果（`f12.py`），
 * 而同一句话在 multipart 的**表单字段**里是 400 `请求参数 keepOriginalName 必须是
 * true 或 false`（`f9.py`）。两条入口的严格度不同，所以有两个函数，不要合并。
 */
export function lenientBooleanOf(value: string | null): boolean {
  return value === 'true'
}

/**
 * 表单字段里的布尔（multipart 的 `keepOriginalName`）。
 *
 * **严格**：空值取默认，其余必须是 `true` / `false`，否则
 * `请求参数 keepOriginalName 必须是 true 或 false`（`f9.py` 实测）。
 *
 * 为什么与查询串那条不同：Kotlin 在这里调的是 `String.toBooleanStrictOrNull()`，
 * 而查询串那条走的是 Ktor 的委托转换（失败给 null，不抛）。
 */
export function strictBooleanOf(
  value: string | null | undefined,
  name: string,
  fallback: boolean,
): boolean {
  const trimmed = value?.trim()
  if (trimmed === undefined || trimmed === null || trimmed.length === 0) return fallback
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  throw platformError('validation', `请求参数 ${name} 必须是 true 或 false`)
}

/**
 * `validateFileContentLength()` 的两条判据，文案逐字对齐 Kotlin。
 *
 * 两条的次序有意义：`0` 与负数先报「内容不能为空」，再报「太大」。
 */
export function validateFileContentLength(contentLength: number | bigint): void {
  const size = typeof contentLength === 'bigint' ? contentLength : BigInt(contentLength)
  if (size <= 0n) {
    throw platformError('validation', '文件内容不能为空')
  }
  if (size > BigInt(MAX_FILE_SIZE_BYTES)) {
    throw platformError('validation', `文件大小不能超过 ${MAX_FILE_SIZE_BYTES} 字节`)
  }
}

/**
 * 文件夹上传的累计大小上限。
 *
 * 单文件上限对**累计**也成立（Kotlin `addStagedFileBytes`），因为整批最终要进
 * 同一个对象存储、同一批元数据行。超额文案与单文件不同（「上传文件总大小」），
 * 前端据此区分「某一个文件太大」与「整批太大」。
 */
export function addStagedFileBytes(stagedBytes: number, fileBytes: number): number {
  if (fileBytes < 0 || stagedBytes < 0) {
    throw new Error('文件大小不能为负数')
  }
  if (fileBytes > MAX_FILE_SIZE_BYTES || stagedBytes > MAX_FILE_SIZE_BYTES - fileBytes) {
    throw platformError('validation', `上传文件总大小不能超过 ${MAX_FILE_SIZE_BYTES} 字节`)
  }
  return stagedBytes + fileBytes
}
