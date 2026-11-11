// 图元源码的体积上限：模板 / HTML / 标准 SVG 都按「字符串长度（UTF-16 码元）」计。
//
// 为什么不是 64 KiB：AI 生成或矢量描摹出来的图标，一条路径的 `d` 就可能有几十万字符，
// 64 KiB 会把「刚生成就能用」的图元挡在门外，而单条资产本身还有 4 MiB 的落库上限兜底。
// 1 MiB 足以容纳一份完整 SVG / 整段网页，同时仍能防住误粘整个工程的极端输入。
// 三处必须同步：本文件、catalog.mjs 的校验、JVM 的 ScadaAssetValidation.kt。
export const SYMBOL_SOURCE_MAX_LENGTH = 1024 * 1024

/** 单个路径部件的 `d`：与源码同一上限，避免「源码能存、转成 parts 后被拒」。 */
export const SYMBOL_PATH_MAX_LENGTH = SYMBOL_SOURCE_MAX_LENGTH

/** 报错文案里带上人类可读的体量，作者不必自己换算字符数。 */
export function symbolLimitLabel(limit) {
  const kib = limit / 1024
  return kib >= 1024 && Number.isInteger(kib / 1024)
    ? `${limit} 个字符（${kib / 1024} MiB）`
    : `${limit} 个字符（${Math.round(kib)} KiB）`
}
