/**
 * 分栏断点：容器宽度低于 `stack` 时，左右分栏改为上下分栏。
 *
 * 这是**容器**宽度，不是视口宽度：同一页面在抽屉、弹窗与整页里可用宽度不同，
 * 只看 `window.innerWidth` 会让抽屉里的分栏永远不换行。
 */
export interface SplitPaneBreakpoints {
  stack?: number
}
