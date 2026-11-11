/** 裸 SVG 片段（一串 <path>、没有 <svg> 根元素）→ 补齐 <svg viewBox> 外壳。 */
export function wrapBareSvgFragment(
  fragment: string,
  size?: { width?: number; height?: number }
): string
/** 片段里所有图形的包围盒；没有任何可用坐标时返回 null。 */
export function svgFragmentBounds(fragment: string): {
  x: number
  y: number
  width: number
  height: number
} | null
/** path `d` 里的坐标点（用于算包围盒，不含弧的鼓出部分）。 */
export function pathPoints(d: string): { x: number; y: number }[]
