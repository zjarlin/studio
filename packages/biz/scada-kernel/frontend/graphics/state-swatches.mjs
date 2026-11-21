// 状态色块：直接取画布同一份调色板（canvas-theme 的 SYMBOL_ACCENTS），
// 让「色块显示的颜色」与「选中后图元实际渲染的颜色」是同一个值，不另写一份色表。
import { SYMBOL_STATES, symbolPalette } from '@canvas-kernel/catalog/catalog.mjs'

/**
 * 状态 → 强调色。四个状态之间只有 accent 不同（body/outline/muted 由主题决定），
 * 所以色块只画 accent，它恰好就是切换状态时唯一变化的那一格。
 *
 * @param {'dark' | 'light'} theme 与画布同一来源：html 上的 dark / light 类。
 */
export function stateSwatches(theme = 'dark') {
  return SYMBOL_STATES.map((state) => ({ state, color: symbolPalette(state, theme).accent }))
}
