// 复合图元（项目图元）的标识派生：`custom_` + 名称拼音。
//
// 前缀不是装饰：服务端 `requireWritableSymbolCode()` 只允许改写 `custom_*`，不带前缀的
// code 会被当成随迁移种入的内置图元并拒绝（「内置图库图元只读，请复制为项目图元后再修改」）。
// 落库后由 `validateIdentity()` 拒改，所以这个对话框只处理新建；重名按已占用 code 推导序号，
// 不做「编辑已有图元时回填」那条路。
//
// 长度上限来自后端两条正则的**交集**：
//   * `SYMBOL_CODE = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/` —— 总共 80 位；
//   * `custom_` 占 7 位，前缀后面必须还有 ≥1 位，所以名称侧最多派生 73 位。
// 写成 80 会让一个长中文名派生出 81 位的标识：表单里看着正常，保存时被判「标识需使用字母、数字和下划线」。
import { uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/** 项目图元标识的固定前缀（后端 `CUSTOM_SYMBOL_PREFIX` 同一个字面量）。 */
export const COMPOSITION_PREFIX = 'custom_'
/** 前缀之后允许的最大长度：`SYMBOL_CODE` 的 80 位减去 `custom_` 的 7 位。 */
export const COMPOSITION_BODY_MAX = 80 - COMPOSITION_PREFIX.length

/**
 * 名称 → 项目图元标识。`三相电表` → `custom_sanXiangDianBiao`，重名依次加 `2`、`3`…
 *
 * `taken` 只该包含**项目图元**（`custom_*`）的 code：内置图元的 code 形状不同
 * （`centrifugal-pump`），拿它们去重没有意义，还会让 `custom_` 前缀的候选被无谓加序号。
 * 名称里没有可转写的字母数字时返回**只有前缀**的串 —— 调用方据此报「请填写名称」，
 * 不编 `custom_untitled` 之类回退名。
 */
export function compositionCodeFromName(name, taken) {
  const body = identifierFromName(name, COMPOSITION_BODY_MAX)
  if (body === '') return COMPOSITION_PREFIX
  // `uniqueIdentifier` 比的是「主体」，而调用方手里是带前缀的完整 code：先剥掉前缀，
  // 否则拿 `bengZu` 去和 `custom_bengZu` 比，永远不相等，重名会撞成同一个标识。
  const bodies = [...(taken ?? [])]
    .filter((code) => typeof code === 'string' && code.startsWith(COMPOSITION_PREFIX))
    .map((code) => code.slice(COMPOSITION_PREFIX.length))
  return COMPOSITION_PREFIX + uniqueIdentifier(body, bodies, COMPOSITION_BODY_MAX)
}

/** 派生结果是否可用（前缀后面还有内容）。 */
export function isCompositionCode(code) {
  return typeof code === 'string' && code.length > COMPOSITION_PREFIX.length
}
