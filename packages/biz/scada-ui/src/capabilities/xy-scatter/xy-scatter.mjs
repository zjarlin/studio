// XY 曲线（白皮书 §5.7.1）：以两个变量互为坐标绘制点集，支持线型、颜色、量程、
// 标记图形与近端标记。纯计算，不接触 DOM。

/** 标记图形：白皮书要求可设置标记图形。 */
export const MARKER_SHAPES = [
  { value: 'circle', label: '圆点' },
  { value: 'square', label: '方块' },
  { value: 'triangle', label: '三角' },
  { value: 'diamond', label: '菱形' }
]

/**
 * 按采样时刻配对两条序列，得到 (x, y) 点集。
 * 只有同一时刻两侧都是有限数值时才成点；缺测不留 0。
 */
export function buildPairs(xPoints, yPoints) {
  const yMap = new Map()
  for (const point of yPoints ?? []) {
    if (point && point.v !== null && point.v !== undefined && Number.isFinite(Number(point.t))) {
      yMap.set(Number(point.t), point.v)
    }
  }
  const pairs = []
  for (const point of xPoints ?? []) {
    if (point?.v === null || point?.v === undefined) continue
    const t = Number(point.t)
    if (!Number.isFinite(t) || !yMap.has(t)) continue
    pairs.push({ t, x: point.v, y: yMap.get(t) })
  }
  pairs.sort((left, right) => left.t - right.t)
  return pairs
}

/** 二维坐标域；常量或空集时给出可用窄带。 */
export function xyDomain(pairs, axis) {
  let min = Infinity
  let max = -Infinity
  for (const pair of pairs ?? []) {
    const value = pair?.[axis]
    if (!Number.isFinite(value)) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 }
  if (min === max) {
    const delta = Math.max(Math.abs(min) * 0.05, 1)
    return { min: min - delta, max: max + delta }
  }
  return { min, max }
}

export function scale(value, domain, size, pad) {
  const span = domain.max - domain.min
  const inner = Math.max(size - pad * 2, 1)
  // 窄带/常量：把该值放在内区间中点，避免越界。
  if (!Number.isFinite(span) || span <= 0) return pad + inner / 2
  const ratio = Math.min(Math.max((value - domain.min) / span, 0), 1)
  return pad + ratio * inner
}

/** 折线路径：XY 曲线同样可用线型连线。 */
export function xyPath(pairs, { xDomain, yDomain, width, height, pad, dashed = false }) {
  if (!pairs?.length) return ''
  const steps = dashed ? 1 : -1
  const coords = []
  for (let index = 0; index < pairs.length; index += 1) {
    if (steps > 0 && index > 0 && index < pairs.length - 1 && index % steps === 0) {
      // 断开处用 M 重新起笔，形成虚线观感。
      coords.push(null)
    }
    const pair = pairs[index]
    const x = scale(pair.x, xDomain, width, pad).toFixed(2)
    const y = scale(pair.y, yDomain, height, pad).toFixed(2)
    coords.push(`${x},${y}`)
  }
  let path = ''
  let pen = false
  for (const coord of coords) {
    if (coord === null) {
      pen = false
      continue
    }
    path += (pen ? 'L' : 'M') + coord
    pen = true
  }
  return path
}

/**
 * 近端标记：取与给定坐标（默认点集末尾）最近的 N 个点。
 * 白皮书「近端标记个数、近端标记醒目」。
 */
export function nearestMarkers(pairs, reference, count) {
  const limit = Math.max(0, Math.floor(Number(count) || 0))
  if (!limit || !pairs?.length) return []
  const rx = Number(reference?.x)
  const ry = Number(reference?.y)
  const target =
    Number.isFinite(rx) && Number.isFinite(ry)
      ? { x: rx, y: ry }
      : { x: pairs[pairs.length - 1].x, y: pairs[pairs.length - 1].y }
  return [...pairs]
    .map((pair) => ({ pair, distance: Math.hypot(pair.x - target.x, pair.y - target.y) }))
    .sort((left, right) => left.distance - right.distance)
    .slice(0, limit)
    .map((item) => item.pair)
}

/** 标记画面：把标记图形转成 SVG 元素描述，供面板渲染。 */
export function markerSymbol(shape, cx, cy, radius) {
  const r = Number(radius) || 3
  const x = Number(cx)
  const y = Number(cy)
  switch (shape) {
    case 'square':
      return { type: 'rect', x: x - r, y: y - r, width: r * 2, height: r * 2 }
    case 'triangle':
      return { type: 'polygon', points: `${x},${y - r} ${x + r},${y + r} ${x - r},${y + r}` }
    case 'diamond':
      return { type: 'polygon', points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}` }
    case 'circle':
    default:
      return { type: 'circle', cx: x, cy: y, r }
  }
}
