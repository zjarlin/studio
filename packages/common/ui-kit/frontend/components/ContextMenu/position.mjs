/**
 * 把右键菜单的左上角夹进视口。
 *
 * 单独成文件而不是留在 `.vue` 里：这是唯一需要真正验证的几何计算，
 * 写成 SFC 内部函数就只能靠截图肉眼看「有没有溢出屏幕」，而贴边溢出
 * 恰恰是最容易在宽屏上被漏掉的一类缺陷 —— 开发机的窗口通常没贴边。
 *
 * @param {{ x: number, y: number, width: number, height: number,
 *           viewportWidth: number, viewportHeight: number, gutter?: number }} input
 * @returns {{ left: number, top: number }}
 */
export function clampToViewport({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  gutter = 8
}) {
  // 面板比视口还宽时不夹（夹了会变成负数，反而把左边切掉）：
  // 那种情况只能靠 min-width 或内部滚动解决，不是定位的职责。
  const maxLeft = viewportWidth - width - gutter
  const maxTop = viewportHeight - height - gutter
  return {
    left: Math.max(gutter, Math.min(x, Math.max(gutter, maxLeft))),
    top: Math.max(gutter, Math.min(y, Math.max(gutter, maxTop)))
  }
}
