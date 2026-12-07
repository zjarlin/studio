import { boolOf, dateTimeText, optionalInt, textOf } from '@zjarlin/system-api/backend'
import { optionalText } from '@zjarlin/scalar-kit/shared'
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

/**
 * 时间列 → `yyyy-MM-dd HH:mm:ss.SSS`（**毫秒精度**的墙钟原文，给 `ETag` 的时间基用）。
 *
 * 与 {@link storedFileView} 里的 `updateTime` 是同一个值，只差精度：协议口径截到秒
 * （Jackson 不带小数），而 Kotlin 的 `entityTag()` 拿的是内存里那个 `LocalDateTime`，
 * `toEpochMilli()` 会把微秒截到毫秒 —— 实测 `infra_file.update_time` 就是
 * `2026-11-05 17:05:36.562593`，`ETag` 末尾是 `…562`。
 *
 * 两种方言各取其所：
 *
 * | 来源 | 处置 |
 * | --- | --- |
 * | `pg` 的 `Date`（按**本地**时区解释无时区字面量） | 本地 getter 取年月日时分秒 + 毫秒 |
 * | sql.js 的 `TEXT` | 有小数就保留三位，没有就补 `.000` |
 *
 * 用本地 getter 的理由与 `dateTimeText` 完全相同：偏移在「解析字面量」与
 * 「格式化 Date」里各出现一次、方向相反，所以还原出的永远是库里那串原文。
 */
export function storedFileTimeText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined
    }
    const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
    return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
      + `.${pad(value.getMilliseconds(), 3)}`
  }
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?/.exec(String(value))
  if (match === null) {
    return undefined
  }
  // 微秒 → 毫秒：右补零到 3 位再取前 3 位（`.5` 是 500ms，`.562593` 是 562ms）。
  return `${match[1]} ${match[2]}.${(match[3] ?? '').padEnd(3, '0').slice(0, 3)}`
}

/** 可空文本：`null` / `undefined` → `null`，其余 `String()`（空串保留；口径见 `@zjarlin/scalar-kit` 的 `optionalText`）。 */
export const optionalTextOf = optionalText
