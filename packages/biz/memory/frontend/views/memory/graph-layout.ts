/**
 * 确定性力导向布局（照搬旧插件 `frontend/src/views/graph_layout.rs`）。
 *
 * 相同输入必须得到相同坐标：重绘、轮询或换人打开时节点不能跳位。所以不用
 * d3-force（含随机抖动与时间步），而是黄金角螺旋起手 + 固定迭代次数 + 降温，
 * 最后等比铺满画布。
 *
 * 节点数上限由后端决定（`/memory/graph` 至多 200 节点），这里的复杂度是
 * `O(n² × iterations)`：200 节点 = 4 万对 × 90 轮 ≈ 360 万次，几十毫秒量级，
 * 放在 `computed` 里可以接受；超过 120 节点时自动降到 90 轮（同旧实现）。
 */
import type { MemoryEdge, MemoryNode } from '@zjarlin/memory-ui/shared'

export const SCENE_WIDTH = 800
export const SCENE_HEIGHT = 600
const GOLDEN_ANGLE = 2.399963229728653
const EDGE_LENGTH = 150
const COOLING_ITERATIONS = 200
const COOLING_ITERATIONS_LARGE = 90

export interface GraphPoint {
  readonly x: number
  readonly y: number
}

/** 迭代中会被就地累加的坐标；对外只暴露只读的 `GraphPoint`。 */
interface MutablePoint {
  x: number
  y: number
}

function spreadToCanvas(points: readonly MutablePoint[]): GraphPoint[] {
  if (points.length === 0) return []
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const { x, y } of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const width = Math.max(1, maxX - minX)
  const height = Math.max(1, maxY - minY)
  const padding = 90
  // 上界避免一两个节点被放大到失真，下界避免大图被压成一团。
  const scale = Math.min(
    Math.max(Math.min((SCENE_WIDTH - padding * 2) / width, (SCENE_HEIGHT - padding * 2) / height), 0.2),
    3,
  )
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  return points.map(({ x, y }) => ({
    x: Math.min(Math.max(SCENE_WIDTH / 2 + (x - centerX) * scale, 60), SCENE_WIDTH - 60),
    y: Math.min(Math.max(SCENE_HEIGHT / 2 + (y - centerY) * scale, 60), SCENE_HEIGHT - 60),
  }))
}

/** 返回 `节点 ID → 坐标`；不在 `nodes` 里的边被忽略（后端可能截断图谱）。 */
export function layoutGraph(
  nodes: readonly MemoryNode[],
  edges: readonly MemoryEdge[],
): Map<string, GraphPoint> {
  const count = nodes.length
  const result = new Map<string, GraphPoint>()
  if (count === 0) return result
  const indexOf = new Map<string, number>()
  nodes.forEach((node, index) => indexOf.set(node.id, index))
  const links: Array<[number, number]> = []
  for (const edge of edges) {
    const source = indexOf.get(edge.source)
    const target = indexOf.get(edge.target)
    if (source !== undefined && target !== undefined) links.push([source, target])
  }
  // 节点少时放大起始半径，否则少量节点会缩在画布中央一小块。
  const spread = count <= 8 ? 190 : 90
  const points: MutablePoint[] = Array.from({ length: count }, (_, index) => {
    const angle = index * GOLDEN_ANGLE
    const radius = spread + (index % 9) * 26
    return {
      x: SCENE_WIDTH / 2 + radius * Math.cos(angle),
      y: SCENE_HEIGHT / 2 + radius * Math.sin(angle),
    }
  })
  const iterations = count > 120 ? COOLING_ITERATIONS_LARGE : COOLING_ITERATIONS
  const forces: MutablePoint[] = Array.from({ length: count }, () => ({ x: 0, y: 0 }))
  for (let step = 0; step < iterations; step += 1) {
    for (let index = 0; index < count; index += 1) {
      const force = forces[index]
      if (force !== undefined) {
        force.x = 0
        force.y = 0
      }
    }
    // 斥力：所有节点两两。
    for (let left = 0; left < count; left += 1) {
      for (let right = left + 1; right < count; right += 1) {
        const a = points[left]
        const b = points[right]
        const fa = forces[left]
        const fb = forces[right]
        if (a === undefined || b === undefined || fa === undefined || fb === undefined) continue
        const dx = a.x - b.x
        const dy = a.y - b.y
        const distance = Math.max(1, Math.hypot(dx, dy))
        const force = 9_000 / (distance * distance)
        const ux = (dx / distance) * force
        const uy = (dy / distance) * force
        fa.x += ux
        fa.y += uy
        fb.x -= ux
        fb.y -= uy
      }
    }
    // 引力：沿边把两端拉到 `EDGE_LENGTH`。
    for (const [source, target] of links) {
      const a = points[source]
      const b = points[target]
      const fa = forces[source]
      const fb = forces[target]
      if (a === undefined || b === undefined || fa === undefined || fb === undefined) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const distance = Math.max(1, Math.hypot(dx, dy))
      const pull = (distance - EDGE_LENGTH) * 0.012
      const ux = (dx / distance) * pull
      const uy = (dy / distance) * pull
      fa.x += ux
      fa.y += uy
      fb.x -= ux
      fb.y -= uy
    }
    // 迭代后期收敛步长，布局稳定下来。
    const cooling = 1 - step / iterations
    for (let index = 0; index < count; index += 1) {
      const point = points[index]
      const force = forces[index]
      if (point === undefined || force === undefined) continue
      const toCenterX = SCENE_WIDTH / 2 - point.x
      const toCenterY = SCENE_HEIGHT / 2 - point.y
      point.x += (force.x + toCenterX * 0.006) * cooling
      point.y += (force.y + toCenterY * 0.006) * cooling
    }
  }
  const spreadPoints = spreadToCanvas(points)
  nodes.forEach((node, index) => {
    const point = spreadPoints[index]
    if (point !== undefined) result.set(node.id, point)
  })
  return result
}

/**
 * 图谱视图的本地状态形状。
 *
 * 放在这里而不是 `.vue` 里：`frontend-architecture-check` 的规则是「页面内不声明
 * interface / type / enum / class」，类型与模型统一住 `shared/`（切片公开入口
 * `public.ts` 再导出）。组件只 import，不自己定义。
 */
export interface GraphViewport {
  x: number
  y: number
  w: number
  h: number
}

export interface GraphSurface {
  view: GraphViewport
  /** 节点本地坐标覆盖；布局是初始值，拖拽后以这里为准。 */
  moved: Record<string, { x: number; y: number }>
}

/** 一次拖拽会话：拖节点或拖画布（pan），`moved` 用来区分「点击」与「拖动」。 */
export interface GraphDrag {
  kind: 'node' | 'pan'
  id: string
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
}
