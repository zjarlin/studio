/**
 * 名称 → 标识的**拼装规则**（纯函数，零运行时依赖）。
 *
 * 这里只回答「一串已经切好的词怎么拼成一个合法标识」，不知道这些词从哪来：
 * 中文名要先由调用方用拼音库切成音节（`三相电表` → `['san','xiang','dian','biao']`），
 * 英文名则原样作为词元传进来。把拼音词典放进本包会让一个「纯值语义」包背 155 KB 的
 * 词典，且让只用 `pageTotal` 的后端包也被迫装汉语字典 —— 所以切词留在业务包，
 * 拼接（大小写、去符号、数字前缀、去重、长度上限）留在这里。
 *
 * 规则与后端标识校验 `[A-Za-z_][A-Za-z0-9_.-]{0,127}` 对齐：保证拼出来的值能直接落库。
 */

/**
 * 标识的长度上限。取**最严的那个消费方**：物模型键 `[A-Za-z_][A-Za-z0-9_.-]{0,127}`。
 * 产品 / 设备的 `product_key` / `device_key` 是 `VARCHAR(255)`，128 对两者都合法，
 * 所以默认值只写一处 —— 不要在每个调用点各写一个 128 / 255。
 */
export const IDENTIFIER_MAX_LENGTH = 128

/** 词元内部的非法字符按分隔符处理：`DN100 水表` 这类混合名会切成多个词。 */
function wordsOf(tokens: readonly string[]): string[] {
  return tokens.flatMap((token) => String(token ?? '').split(/[^A-Za-z0-9]+/)).filter((word) => word !== '')
}

/**
 * 单个词的首字母调整。
 *
 * 全大写缩写（`DN100`、`PT`）整词转小写，避免 `dN100` / `pTMeter` 这种读不出原词的形状；
 * 混写词（`powerMeter`）只动首字母，其余保持调用方给的形状 —— 那样 `powerMeter` 原样通过，
 * 不会被「规范化」成 `Powermeter`。
 */
function titleWord(word: string, index: number): string {
  const head = index === 0 ? word.charAt(0).toLowerCase() : word.charAt(0).toUpperCase()
  const rest = word === word.toUpperCase() ? word.slice(1).toLowerCase() : word.slice(1)
  return head + rest
}

/** 把标识截到落库上限。截断处可能落在词中间，但结果仍是合法标识。 */
export function clampIdentifier(identifier: string, maxLength: number = IDENTIFIER_MAX_LENGTH): string {
  const limit = Math.max(1, Math.trunc(maxLength))
  return identifier.length > limit ? identifier.slice(0, limit) : identifier
}

/**
 * 词元 → camelCase 标识。`['san','xiang','dian','biao']` → `sanXiangDianBiao`，
 * `['Power','Meter']` → `powerMeter`，`['temperature']` → `temperature`。
 *
 * 全空、全符号时返回空串：调用方据此决定是报「请填写名称」还是回退到别的基名，
 * 本函数不替它编一个 `untitled`。
 */
export function identifierFromTokens(tokens: readonly string[], maxLength: number = IDENTIFIER_MAX_LENGTH): string {
  const words = wordsOf(tokens)
  if (words.length === 0) return ''
  const identifier = words.map(titleWord).join('')
  // 数字开头不是合法标识（后端正则要求字母或下划线开头）。
  return clampIdentifier(/^\d/.test(identifier) ? `_${identifier}` : identifier, maxLength)
}

/**
 * 在已有标识里取一个不冲突的：`property` 被占用时依次试 `property2`、`property3`…
 *
 * 只做「基名 + 序号」，不猜语义（不生成 `property_2` 或 `propertyCopy`）——
 * 序号是唯一可预测的形状，用户看到 `wenDu2` 就知道是同名属性的第二行。
 *
 * 基名已经顶到长度上限时先让位给序号再截断：先拼后截会把序号截掉，于是「去重」永远
 * 返回同一个已占用值（死循环或撞唯一索引）。
 */
export function uniqueIdentifier(
  base: string,
  taken: Iterable<string>,
  maxLength: number = IDENTIFIER_MAX_LENGTH
): string {
  if (base === '') return ''
  const used = new Set(taken)
  if (!used.has(base)) return base
  const limit = Math.max(1, Math.trunc(maxLength))
  let index = 2
  for (;;) {
    const suffix = String(index)
    const candidate = `${base.slice(0, Math.max(1, limit - suffix.length))}${suffix}`
    if (!used.has(candidate)) return candidate
    index += 1
  }
}
