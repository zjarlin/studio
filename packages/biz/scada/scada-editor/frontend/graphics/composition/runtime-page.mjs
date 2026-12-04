// 运行态页面控件（查询栏 / 表格 / 按钮 / 表单 / 布局）的定位与显示判据。
//
// 抽成纯函数是因为它踩过两个只有真浏览器才暴露的坑，而两者都不是「算错了」，
// 是**单位搞混了**：
//
// 1. **不能用百分比定位**。容器是 `cover` 自动适配（铺满、左上对齐、超出裁掉），
//    页面矩形的缩放比与偏移都不等于容器的 0,0/100%。用百分比时画布背景与控件各走
//    一套几何，窗口比例与画面比例不同就会整体偏移，越往右下偏得越多。
// 2. **不能把缩放乘进 width/height**。那样盒子被拉大、盒里的内容仍是自然像素
//    （输入框 160px、字号 14px），于是 760×140 的查询栏在运行态铺成 1169×215，
//    查出一大片空白 —— 看起来就是「一张被拉宽的截图」，而不是同一套界面被放大。
//    正确做法是按**声明尺寸**铺盒子，再整体 `scale(own × viewScale)`，并把
//    `transform-origin` 定在左上角（否则会按盒子中心放大、整体偏移）。
//
// 本模块只做纯计算：不读 DOM、不碰 Vue、不依赖视口实现。

/**
 * 运行态页面控件是否走「原生 DOM 层」而不是画布缩略图。
 *
 * 设计态用静态 parts 画缩略图（拖一次不必起一套业务组件）；运行态必须换成真实
 * Vue 组件，否则点击只落到一张图上。组合图元内部的子控件不走这一层 —— 它们由
 * 组合体自己渲染，重复挂载会让同一份配置出现两套控件。
 */
export function isRuntimePageNode(node, pageCodes, compositionParents) {
  if (!node || !pageCodes || !compositionParents) return false
  if (!pageCodes.has(String(node.symbol))) return false
  return !compositionParents.has(node.id)
}

/**
 * 运行态页面控件的盒子样式。
 *
 * @param node    `{ x, y, scale }`（世界坐标与图元自身缩放）
 * @param natural `{ width, height }`（图元声明几何，不是渲染尺寸）
 * @param viewport `{ x, y, scale }`（画布视口变换）
 * @returns `{ left, top, width, height, transform }`，单位一律 px
 */
export function runtimePageStyle(node, natural, viewport) {
  const view = viewport ?? { x: 0, y: 0, scale: 1 }
  const viewScale = Number(view.scale) || 1
  const own = Number(node?.scale) || 1
  const width = Number(natural?.width) || 0
  const height = Number(natural?.height) || 0
  return {
    left: `${(Number(view.x) || 0) + (Number(node?.x) || 0) * viewScale}px`,
    top: `${(Number(view.y) || 0) + (Number(node?.y) || 0) * viewScale}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `scale(${own * viewScale})`
  }
}

/**
 * 设计态是否应该跳过这颗图元的静态 parts。
 *
 * 运行态的页面控件已经由 `.runtime-page-layer` 用真实 DOM 画了一遍；如果画布上
 * 再叠一层静态缩略图（灰白描边 + 白底），它就压在真实控件下面 —— 表现为
 * 「改了画面背景看不见」与「运行态看着像一张图」。设计态则相反：必须画，因为
 * 缩略图是它在画布上可被选中、可被拖动的那个外观。
 */
export function shouldSkipCanvasParts(editing, symbol, pageCodes) {
  if (editing) return false
  return Boolean(pageCodes && pageCodes.has(String(symbol)))
}
