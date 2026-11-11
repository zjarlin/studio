// 图元源码的体积提示：数字只来自 canvas-kernel 的 symbol-limits.mjs，
// 编辑器不自己写一份 65536 / 1048576，否则改上限时又要四处同步。
import {
  SYMBOL_SOURCE_MAX_LENGTH,
  symbolLimitLabel
} from '../../../../../common/canvas-kernel/src/template/symbol-limits.mjs'

export const SYMBOL_SOURCE_LIMIT = SYMBOL_SOURCE_MAX_LENGTH

/**
 * 编辑器页眉用的「已用 / 上限」。
 * `near` 用于在接近上限时变黄提醒，但仍可保存；`over` 才是保存时会被拒绝的状态。
 */
export function sourceUsage(source) {
  const length = String(source ?? '').length
  const limit = SYMBOL_SOURCE_MAX_LENGTH
  return {
    length,
    limit,
    over: length > limit,
    near: length <= limit && length >= limit * 0.8,
    label: `${length} / ${limit} 字符`,
    title: `源码上限 ${symbolLimitLabel(limit)}`
  }
}
