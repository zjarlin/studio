import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_ICON_RENDERER: Token<IconRendererPort> = Symbol.for('host:icon-renderer')

export interface IconRendererPort {
  /**
   * 把 iconify 名（`ep:plus`、`mdi:apple`）渲染成 SVG。
   * 返回 `null` / `undefined` 表示当前宿主没有这个图标（组件会保留空 span 让宿主 SVG 管线兜底）。
   */
  renderSVG(icon: string, options?: Record<string, unknown>): SVGElement | null | undefined
}
