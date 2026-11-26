// 驾驶舱偏好的归一化：偏好文件里的 JSON 只是「候选值」，最终形态由这里决定。
//
// 为什么单独成 .mjs：`node --test` 直接跑它，不经过 Vite / TS。
// 段选择、回落、批量设置的判据都在这里，设置面板与首屏读的是同一份实现。

/** 空偏好；也是「恢复默认」写入的值。 */
export const EMPTY_COCKPIT_CONFIG = Object.freeze({})

/** 呈现器标识：`scada/published-page` 这类「命名空间/能力」写法。 */
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[-/][a-z0-9]+)*$/
/** 画面标识：与组态发布页、菜单路径末段的约束一致。 */
const CODE_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/

/**
 * 把任意形状的偏好值收敛成驾驶舱偏好。
 *
 * `kind` 与 `code` 必须**一起**成立才算一次有效选择：只有 `code` 没有 `kind` 时，
 * 落到哪个呈现器上是随机的（依赖 `useAll()` 的顺序），那比「没有驾驶舱」更难排查。
 */
export function normalizeCockpitConfig(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return EMPTY_COCKPIT_CONFIG
  const kind = typeof value.kind === 'string' ? value.kind.trim() : ''
  const code = typeof value.code === 'string' ? value.code.trim() : ''
  if (!KIND_PATTERN.test(kind) || !CODE_PATTERN.test(code)) return EMPTY_COCKPIT_CONFIG
  const title = typeof value.title === 'string' ? value.title.trim() : ''
  return title ? { kind, code, title } : { kind, code }
}

/** 偏好值 → 选择；未设置或形状不完整时返回 `undefined`。 */
export function selectionOf(config) {
  if (!config || !config.kind || !config.code) return undefined
  return { kind: config.kind, code: config.code, title: config.title ?? config.code }
}
