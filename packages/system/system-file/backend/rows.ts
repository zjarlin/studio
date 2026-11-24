import { boolOf, dateTimeText, optionalInt, textOf } from '@zjarlin/system-api/backend'
import type { StoredFileRow, StoredFileView } from './contract.ts'

/**
 * `infra_file` 的一行 → 协议视图。
 *
 * 四个归一函数全部复用 `system-api` 的（`textOf` / `dateTimeText` / `boolOf` /
 * `optionalInt`）：两种方言的差异（sql.js 的 `TEXT` 时间戳 vs `pg` 的 `Date`、
 * 布尔 `0/1` vs `true/false`）在那一处已经收口，这里再写一遍就是第二份真相。
 *
 * 唯一的翻译是**「缺省」的两种说法**：`system-api` 的 `optionalText` /
 * `dateTimeText` 用 `undefined` 表示「没有」，而协议里 `StoredFile.type` 之类是
 * `String?`，JSON 上必须是 `null`（前端 `?.` 与 `??` 对两者的行为不同，但
 * `'type' in row` 不同）—— 所以这里显式 `?? null`。
 *
 * ## `url` 是算出来的，不是读出来的
 *
 * Kotlin 侧 `StoredFile.url` 是 `@Formula(dependencies = ["id"])`：
 *
 * ```kotlin
 * @Formula(dependencies = ["id"])
 * val url: String
 *     get() = "/infra/file/content/$id"
 * ```
 *
 * 公式列在 Jimmer 里**不进 SQL**（除非显式选中），列本体也已经在
 * `V20260825_130100__drop_stored_file_url.sql` 里删掉了。所以这里同样按 id 拼，
 * 不查库、不缓存 —— 公式里没有任何外部输入，两处各算一次的结果必然相同，
 * 而存一份副本的唯一效果是「删了文件之后 url 还留在别的地方」。
 */
export function storedFileView(row: StoredFileRow): StoredFileView {
  const id = textOf(row.id) ?? ''
  return {
    id,
    createTime: dateTimeText(row.createTime) ?? '',
    updateTime: dateTimeText(row.updateTime) ?? null,
    name: optionalTextOf(row.name),
    path: textOf(row.path) ?? '',
    size: optionalInt(row.size) ?? 0,
    type: optionalTextOf(row.type),
    publicAccess: boolOf(row.publicAccess),
    contentSha256: optionalTextOf(row.contentSha256),
    url: `/infra/file/content/${id}`,
  }
}

/** 可空文本：`null` / `undefined` → `null`，其余原样（空串保留成空串）。 */
export function optionalTextOf(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}
