// 新图元的落点：**不与已有图元重叠**。
//
// 为什么需要它：调色板点一下（而不是拖）时，落点是「视口中央」或
// `180 + n*24 / 140 + n*24` 的步进偏移。24px 的步进对大图元毫无意义 ——
// 「查询分页表格」是 1040×640、「左树右表」是 1400×840，两个连点下去第二颗
// 会把第一颗**整个盖住**。用户看到的是「只有一颗，另一个没加上」，
// 而这恰好是「画布上不像多图元拼出来的画面」最直接的成因。
//
// 判据只有一条：矩形相交就要挪。通道是「先向右排，排不下换行」——
// 与文件管理器放图标同一种直觉，不引入任何布局算法。

/** 图元之间的最小间隙（px）。太小会让相邻两颗的边框粘在一起，选不中靠里那颗。 */
export const PLACEMENT_GAP = 16

/**
 * @param {object} options
 * @param {{x:number,y:number}} options.candidate 期望落点（左上角）
 * @param {{width:number,height:number}} options.size 新图元的声明尺寸
 * @param {ReadonlyArray<{x:number,y:number,width:number,height:number}>} options.occupied 已有矩形
 * @param {{width:number,height:number}} options.scene 画面尺寸（换行的右边界）
 * @returns {{x:number,y:number}} 不重叠的落点
 */
export function freeSpotOf({ candidate, size, occupied, scene }) {
  const width = Math.max(1, Number(size?.width) || 1)
  const height = Math.max(1, Number(size?.height) || 1)
  const sceneWidth = Math.max(width, Number(scene?.width) || width)
  const boxes = (occupied ?? []).filter(
    (box) => box && Number.isFinite(box.x) && Number.isFinite(box.y)
      && Number(box.width) > 0 && Number(box.height) > 0
  )

  const startX = Math.max(0, Math.round(Number(candidate?.x) || 0))
  const startY = Math.max(0, Math.round(Number(candidate?.y) || 0))

  // 先在同一行往右找；找到行尾就换到「当前已占用区的最下沿 + 间隙」。
  let x = startX
  let y = startY
  // 上限只是守卫：每轮要么右移要么下移，正常画面里一两轮就落位。
  for (let guard = 0; guard < 400; guard += 1) {
    const rect = { x, y, width, height }
    const blocker = boxes.find((box) => overlaps(rect, box))
    if (blocker === undefined) return { x, y }
    // 挪到这块障碍的右侧，能放下就继续在同一行找；否则换行。
    const nextX = Math.round(blocker.x + blocker.width + PLACEMENT_GAP)
    if (nextX + width <= sceneWidth) {
      x = nextX
      continue
    }
    x = startX
    y = Math.round(Math.max(y, bottomOf(boxes)) + PLACEMENT_GAP)
  }
  return { x: startX, y: Math.round(bottomOf(boxes) + PLACEMENT_GAP) }
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width
    && a.y < b.y + b.height && b.y < a.y + a.height
}

function bottomOf(boxes) {
  return boxes.reduce((bottom, box) => Math.max(bottom, box.y + box.height), 0)
}

/**
 * 把「画布」撑到装得下这批落点的尺寸。
 *
 * 为什么必须有这一步：`validateScene` 会把每个图元夹回画布内（`clampNodePosition`），
 * 于是「1400×840 的左树右表 + 1040×640 的查询分页表格」放进 1440×900 的画面时，
 * 第二颗被夹到 (180,234) —— 与第一颗整块重叠。落点算得再对也没用，画布本身装不下。
 *
 * 判据与夹取规则同源：右侧要留 `max(width, 144)`（小图标要给名称标签留位置），
 * 下方要留 `height + 26`（标签命中区）。只放大不缩小，且不超过后端 8192 的硬限。
 */
export const PLACEMENT_LABEL_BOTTOM = 26
export const PLACEMENT_LABEL_RIGHT = 144
export const PLACEMENT_MAX_SIZE = 8192

/**
 * @param {object} options
 * @param {{x:number,y:number,width:number,height:number}} options.spot 已算好的落点
 * @param {{width:number,height:number}} options.scene 当前画面尺寸
 * @returns {{width:number,height:number,grown:boolean}} 需要的最小画面尺寸
 */
export function canvasForSpot({ spot, scene }) {
  const width = Number(scene?.width) || 0
  const height = Number(scene?.height) || 0
  const right = Math.max(Number(spot?.width) || 0, PLACEMENT_LABEL_RIGHT)
  const needWidth = Math.ceil((Number(spot?.x) || 0) + right)
  const needHeight = Math.ceil((Number(spot?.y) || 0) + (Number(spot?.height) || 0) + PLACEMENT_LABEL_BOTTOM)
  const next = {
    width: Math.min(PLACEMENT_MAX_SIZE, Math.max(width, needWidth)),
    height: Math.min(PLACEMENT_MAX_SIZE, Math.max(height, needHeight))
  }
  return { ...next, grown: next.width > width || next.height > height }
}
