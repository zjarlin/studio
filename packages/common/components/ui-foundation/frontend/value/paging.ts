import { UiPagination } from '@zjarlin/ui-overlay'
/**
 * 分页总数收敛。
 *
 * 后端 `PageResult.total` 在 Kotlin 侧是 `Long` 且序列化成**字符串**（雪花 ID / 大表计数
 * 越过 `Number.MAX_SAFE_INTEGER` 后仍要精确），所以前端拿到的 `total` 可能同时是
 * `number`、`'9223372036854775807'` 或 `undefined`。Element Plus 的 `UiPagination`
 * 用 `typeof v !== 'number'` 判「这个 prop 没传」：字符串 `total` 会让它走
 * `assertValidUsage` 的失败分支，`console.warn` 一句「使用了一些已被废弃的用法」并
 * 直接 `return null` —— 症状是**分页条整块消失**，而不是显示错误的页数。
 *
 * 因此凡是把后端 `total` 交给分页组件的地方都要过这一层。超出安全整数的计数会退化成
 * 近似值（`Number` 只有 53 位尾数）：分页只需要「够大、能算总页数」，精确值仍由后端持有，
 * 不要为此把契约改成 number。
 */
export function pageTotal(value: unknown): number {
  const total =
    typeof value === 'string' ? Number(value.trim() === '' ? 0 : value) : Number(value ?? 0)
  if (!Number.isFinite(total) || total < 0) return 0
  return Math.trunc(total)
}
