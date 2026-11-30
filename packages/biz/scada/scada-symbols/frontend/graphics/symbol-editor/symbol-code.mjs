// 全局图元（图元工坊）的标识派生：`custom_` + 名称拼音。
//
// 与复合图元（`scada-editor/graphics/composition/symbol-code.mjs`）同一条规则、同一个前缀：
// 两边都是「项目图元」，落库后共用 `validateIdentity()` 的拒改判据，所以标识必须同形。
// 差别只在**谁提供名称**：复合图元来自保存对话框里刚填的名称，这里来自图元编辑器的名称字段。
//
// 为什么不再用 `custom_1` / `custom_2` 这类序号：标识是画面节点 `node.symbol`、
// 复合图元的依赖快照与 `base_node_relation` 按值引用的键，一个和名称无关的序号
// 事后既猜不出也没法按名字找回；而「名称 → 标识」是全仓唯一的规则，序号不是。
//
// 长度上限来自后端两条正则的交集：`SYMBOL_CODE = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/` 共 80 位，
// `custom_` 占 7 位，前缀之后必须还有 ≥1 位，所以名称侧最多派生 73 位。
import { uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/** 项目图元标识的固定前缀（后端 `CUSTOM_SYMBOL_PREFIX` 同一个字面量）。 */
export const SYMBOL_PREFIX = 'custom_'
/** 前缀之后允许的最大长度：`SYMBOL_CODE` 的 80 位减去 `custom_` 的 7 位。 */
export const SYMBOL_BODY_MAX = 80 - SYMBOL_PREFIX.length

/**
 * 名称 → 与既有项目图元不冲突的 `custom_*` 标识。`三相电表` → `custom_sanXiangDianBiao`。
 *
 * `taken` 只该包含**项目图元**的 code：内置图元的形状不同（`centrifugal-pump`），
 * 拿它们去重没有意义。名称里没有可转写字母数字时返回**只有前缀**的串，
 * 调用方据此报「请填写名称」，不编 `custom_untitled` 之类回退名。
 */
export function symbolCodeFromName(name, taken) {
  const body = identifierFromName(name, SYMBOL_BODY_MAX)
  if (body === '') return SYMBOL_PREFIX
  // `uniqueIdentifier` 比的是「主体」，而调用方手里是带前缀的完整 code：先剥掉前缀，
  // 否则拿 `bengZu` 去和 `custom_bengZu` 比，永远不相等，重名会撞成同一个标识。
  const bodies = [...(taken ?? [])]
    .filter((code) => typeof code === 'string' && code.startsWith(SYMBOL_PREFIX))
    .map((code) => code.slice(SYMBOL_PREFIX.length))
  return SYMBOL_PREFIX + uniqueIdentifier(body, bodies, SYMBOL_BODY_MAX)
}

/** 派生结果是否可用（前缀后面还有内容）。 */
export function isSymbolCode(code) {
  return typeof code === 'string' && code.length > SYMBOL_PREFIX.length
}
