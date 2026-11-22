// 选中图元的快捷编辑：工具条按钮只产出字段补丁，不直接改文档。
// 这些纯函数被工具条与单测共用，范围与 scene.mjs 的校验保持一致。

export const ROTATION_RANGE = [-360, 360]
export const SCALE_RANGE = [0.25, 8]

const round = (value, digits) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/** 旋转增量按 ±360 环绕：工具条连点不会停在上限，也不会产生越界值。 */
export function rotateBy(current, delta) {
  const from = Number.isFinite(current) ? current : 0
  const [min, max] = ROTATION_RANGE
  let next = from + delta
  while (next > max) next -= 360
  while (next < min) next += 360
  return round(next, 2)
}

/** 缩放只做乘法并钳在 0.25..8，保留三位小数（与几何提交精度一致）。 */
export function scaleBy(current, factor) {
  const from = Number.isFinite(current) && current > 0 ? current : 1
  const [min, max] = SCALE_RANGE
  return round(Math.min(max, Math.max(min, from * factor)), 3)
}

/** 装饰段的三块可独立开关区域；工具条与装饰编辑面板共用同一份取值。 */
export const DECORATION_SECTIONS = /** @type {const} */ (['background', 'border', 'shadow'])

/** 装饰各段的默认值：工具条开一个开关时直接落到可用配置，不用先开属性面板。 */
export const DECORATION_DEFAULTS = {
  background: { color: '#0b1a29', radius: 8, padding: 6 },
  border: { color: '#38bdf8', width: 2, radius: 8, dash: 0 },
  shadow: { color: '#000000', blur: 12, x: 0, y: 4, alpha: 0.35 }
}

/**
 * 开关一段装饰：开 → 落默认值；关 → 删掉该段。
 * 返回新对象（不修改入参）；全部关闭时返回 undefined，让文档回到「没有装饰」。
 */
export function toggleDecorationSection(decoration, section, enabled) {
  if (!DECORATION_DEFAULTS[section]) throw new Error('未知装饰段：' + section)
  const next = { ...(decoration ?? {}) }
  if (enabled) {
    next[section] = { ...DECORATION_DEFAULTS[section] }
  } else {
    delete next[section]
  }
  if (Object.keys(next).length === 0) return undefined
  // 装饰一旦被显式开启过，就不再保留「enabled: false」这个反状态，避免开关互相打架。
  if (next.enabled === false) delete next.enabled
  return next
}

/** 工具条开关状态：只有真配了某段才算开启，`enabled: false` 时全部按关闭显示。 */
export function decorationSectionOn(decoration, section) {
  if (!decoration || decoration.enabled === false) return false
  return Boolean(decoration[section])
}
