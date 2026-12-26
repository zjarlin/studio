/**
 * 上传进度快照的形状与两个纯函数。
 *
 * 住在 `model/` 的理由与 `content-type.ts` 相同：只描述「一条快照长什么样」与
 * 「怎么把它写成协议形状」，不碰存储、不碰请求上下文，所以用例可以直接喂。
 *
 * ## 三个 `Long` 字段在 JSON 里是**字符串**
 *
 * Kotlin `FileUploadProgressOutput` 的 `totalBytes` / `uploadedBytes` / `updateTime`
 * 都是 `Long`，平台的 Jackson 配置把它们序列化成字符串；只有 `percent` 是 `Int`，
 * 仍是数字。实测（`/root/wt-probe/f8.py`）：
 *
 * ```json
 * {"uploadId":"probe-1","status":"WAITING","totalBytes":"0","uploadedBytes":"0",
 *  "percent":0,"fileId":null,"errorMessage":null,"updateTime":"1795559539625"}
 * ```
 *
 * 所以 {@link fileUploadProgressOutput} 里做了两次 `String(...)`，而不是直接写数字。
 * 前端 `${'`'}`${percent}` 之类的模板拼接对两种形状都成立，但有的调用点在做
 * `=== '0'` 这种比较 —— 换成数字不会报错，只会静默失效。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { FileUploadProgressOutput } from '../contract.ts'

/** 一进快照：与协议**只差** `percent` 的推导（那一列是算出来的）。 */
export interface UploadProgressSnapshot {
  readonly uploadId: string
  readonly status: string
  readonly totalBytes: number
  readonly uploadedBytes: number
  readonly fileId: string | null
  readonly errorMessage: string | null
  /** 毫秒时间戳（Kotlin `Instant.now().toEpochMilli()`）。 */
  readonly updateTime: number
}

/**
 * 快照 → 协议形状。
 *
 * `percent` 的算法逐字对齐 Kotlin：`(uploadedBytes * 100) / totalBytes` 的**整数除**，
 * 再 `coerceIn(0, 100)`。用 `Math.floor` 而不是四舍五入 —— 99.7% 应该显示 99，
 * 四舍五入会让进度条在最后一帧之前就显示 100%。
 */
export function fileUploadProgressOutput(snapshot: UploadProgressSnapshot): FileUploadProgressOutput {
  const percent = snapshot.totalBytes <= 0
    ? 0
    : Math.min(Math.max(Math.floor((snapshot.uploadedBytes * 100) / snapshot.totalBytes), 0), 100)
  return {
    uploadId: snapshot.uploadId,
    status: snapshot.status,
    totalBytes: String(snapshot.totalBytes),
    uploadedBytes: String(snapshot.uploadedBytes),
    percent,
    fileId: snapshot.fileId,
    errorMessage: snapshot.errorMessage,
    updateTime: String(snapshot.updateTime),
  }
}

/**
 * Kotlin `String.requiredUploadId()`：trim 之后不能为空。
 *
 * 空串的文案是 `uploadId 不能为空`（**不是** `请求参数 uploadId 不能为空`）——
 * 前缀不同不是笔误：这一句是服务层 `ValidationException` 抛的，而
 * 「请求参数 X 不能为空」是 Ktor 的参数委托在**进服务之前**抛的。
 * 两条路径的文案在 JVM 上就不同，所以这里也保留两个。
 */
export function requireUploadId(uploadId: string): string {
  const normalized = uploadId.trim()
  if (normalized.length === 0) {
    throw platformError('validation', 'uploadId 不能为空')
  }
  return normalized
}

/** Kotlin `PROGRESS_TTL_SECONDS = 60 * 60`，换算成毫秒。 */
export function uploadProgressTtlMillis(): number {
  return 60 * 60 * 1000
}

/** 同一份 TTL 的**秒**表示：`platform_cache_entry.expires_at` 是按秒算的。 */
export function uploadProgressTtlSeconds(): number {
  return uploadProgressTtlMillis() / 1000
}

/**
 * 缓存里那一份 JSON → 快照；形状不对回 `null`（调用方当作「没有这条记录」）。
 *
 * ## 为什么落的是**协议形状**而不是内部快照
 *
 * 缓存的值是 `JSON.stringify(fileUploadProgressOutput(snapshot))` —— 也就是
 * Kotlin 用 Jackson 写进去的那**同一个文档**（`totalBytes` 等 `Long` 已字符串化）。
 * 于是灰度期间「JVM 写、TS 读」与「TS 写、JVM 读」都成立，而内部快照少一个
 * `percent`（那是算出来的），直接落它会得到两种形状的缓存值。
 *
 * ## 为什么形状不对**不抛**
 *
 * Kotlin `objectMapper.readValue(json, …)` 在 JSON 坏掉时抛 `JsonProcessingException`
 * → 500。这里选择当作「没有记录」（`WAITING`）：
 *
 * - 缓存本来就是**可能没有**的东西，`get` 的契约已经是「没有就回 WAITING」；
 * - 形状不对的两种真实来源是「灰度期两个版本共存」与「库被人手改过」，
 *   两者都不该让一个**轮询进度**的请求变成 500 —— 那个请求的语义是「顺便问问」。
 *
 * 这是一处**有意偏离**，台账已记账。
 */
export function progressSnapshotOf(value: unknown): UploadProgressSnapshot | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const uploadId = textField(record.uploadId)
  const status = textField(record.status)
  const totalBytes = intField(record.totalBytes)
  const uploadedBytes = intField(record.uploadedBytes)
  const updateTime = intField(record.updateTime)
  if (uploadId === null || status === null) return null
  if (totalBytes === null || uploadedBytes === null || updateTime === null) return null
  // `fileId` / `errorMessage` 是**可空**的：`null` 与缺失都表示「没有」。
  return {
    uploadId,
    status,
    totalBytes,
    uploadedBytes,
    fileId: textField(record.fileId),
    errorMessage: textField(record.errorMessage),
    updateTime,
  }
}

/**
 * 文本字段：字符串原样，数字转成十进制串（Jackson 若把 `Long` 写成数字也能读）。
 * 其余形状（含 `null` / `undefined` / 对象）回 `null`。
 */
function textField(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value))
  return null
}

/** 整数字段：字符串与数字都收（缓存值里是字符串，兼容数字形态）。 */
function intField(value: unknown): number | null {
  const text = textField(value)
  if (text === null) return null
  const parsed = Number(text)
  return Number.isSafeInteger(parsed) ? parsed : null
}

/**
 * 终态判据（`COMPLETED` / `FAILED`）。
 *
 * SSE 那条端点在 Kotlin 里靠它决定「还推不推」；本仓的 SSE 是一次性快照，
 * 但这个判据仍被 `route.ts` 用来说明「为什么一次性就够了」。
 */
export function isTerminalStatus(status: string): boolean {
  return status === 'COMPLETED' || status === 'FAILED'
}
