/**
 * 把 libredwg 转换出的 `DwgDatabase` 渲染成 SVG。
 *
 * ## 为什么不用库自带的 `dwg_to_svg`
 *
 * 它在若干实体（表格、未知类型）上会抛错，**一个坏实体就让整张图空白**；较新的
 * 图纸版本还可能中途中断。这里按实体类型逐条转换、每条单独兜底（`try` 在外层
 * `collect` 里），保证「能画多少画多少」，并把跳过的实体类型回报给用户。
 *
 * 旧插件 `dwg-render.js`（471 行）的逐条移植。约定不变：
 * - DWG/DXF 的角度都以**弧度**给出，从 start 逆时针扫到 end；
 * - SVG 的 y 轴向下，所以画的时候取 y 的负向把数学坐标翻到屏幕上；
 * - 每个实体包一层 `<g data-layer="…">`，图层开关与文字搜索据此操作现有 DOM，
 *   不重新解析图纸。
 */

const MAX_ENTITIES = 200_000
const MAX_TEXT = 300
const STROKE = '#2b3a45'

// ────────────────────────────── 仿射矩阵 `[a b c d e f]` ──────────────────────────────
type Matrix = readonly [number, number, number, number, number, number]
type Vec2 = readonly [number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

function apply(m: Matrix, x: number, y: number): Vec2 {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function translation(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y]
}

function scaling(x: number, y: number): Matrix {
  return [x, 0, 0, y, 0, 0]
}

function rotation(angle: number): Matrix {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [cos, sin, -sin, cos, 0, 0]
}

/** 矩阵的线性缩放（取第一列的模长），用来把半径 / 文字高度换算到屏幕单位。 */
const linearScale = (m: Matrix): number => Math.hypot(m[0], m[1]) || 1

// ────────────────────────────── 数值 ──────────────────────────────
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const point = (value: unknown): Vec2 => {
  const source = value as { x?: unknown; y?: unknown } | undefined
  return [num(source?.x), num(source?.y)]
}

class Box {
  minX = Infinity
  minY = Infinity
  maxX = -Infinity
  maxY = -Infinity

  add(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < this.minX) this.minX = x
    if (y < this.minY) this.minY = y
    if (x > this.maxX) this.maxX = x
    if (y > this.maxY) this.maxY = y
  }

  get empty(): boolean {
    return this.minX > this.maxX
  }
}

// ────────────────────────────── 中间表示 ──────────────────────────────
interface Drawn {
  readonly kind: string
  readonly layer?: unknown
  readonly a?: Vec2
  readonly b?: Vec2
  readonly c?: Vec2
  readonly radius?: number
  readonly start?: number
  readonly end?: number
  readonly radiusX?: number
  readonly radiusY?: number
  readonly angle?: number
  readonly vertices?: readonly { point: Vec2; bulge: number }[]
  readonly closed?: boolean
  readonly points?: readonly Vec2[]
  readonly outlineOnly?: boolean
  readonly faint?: boolean
  readonly p?: Vec2
  readonly height?: number
  readonly text?: string
  readonly radians?: number
  readonly origin?: Vec2
  readonly dir?: Vec2
  readonly from?: boolean
}

interface Skipped {
  count: number
  readonly types: Set<string>
}

interface BlockRecord {
  name?: string
  entities?: unknown[]
}

interface DwgDatabase {
  header?: { ACADVER?: unknown }
  entities?: unknown[]
  tables?: {
    LAYER?: { entries?: unknown[] }
    BLOCK_RECORD?: { entries?: BlockRecord[] }
  }
}

/** 实体放宽成 `Record<string, unknown>`：DWG/DXF 的字段随类型变化，逐个声明得不偿失。 */
type Entity = Record<string, unknown>

function collect(
  entities: readonly unknown[] | undefined,
  matrix: Matrix,
  box: Box,
  out: Drawn[],
  depth: number,
  skipped: Skipped,
  blocks: ReadonlyMap<string, unknown[]>,
): void {
  if (depth > 16 || out.length >= MAX_ENTITIES) return
  for (const raw of entities ?? []) {
    if (out.length >= MAX_ENTITIES) return
    try {
      visit(raw as Entity, matrix, box, out, depth, skipped, blocks)
    } catch {
      skipped.count += 1
    }
  }
}

function visit(
  entity: Entity,
  matrix: Matrix,
  box: Box,
  out: Drawn[],
  depth: number,
  skipped: Skipped,
  blocks: ReadonlyMap<string, unknown[]>,
): void {
  const layer = entity.layer
  switch (entity.type) {
    case 'LINE': {
      const a = apply(matrix, ...point(entity.startPoint))
      const b = apply(matrix, ...point(entity.endPoint))
      box.add(...a)
      box.add(...b)
      out.push({ kind: 'line', a, b, layer })
      return
    }
    case 'CIRCLE': {
      const c = apply(matrix, ...point(entity.center))
      const radius = Math.abs(num(entity.radius)) * linearScale(matrix)
      box.add(c[0] - radius, c[1] - radius)
      box.add(c[0] + radius, c[1] + radius)
      out.push({ kind: 'circle', c, radius, layer })
      return
    }
    case 'ARC': {
      const c = apply(matrix, ...point(entity.center))
      const radius = Math.abs(num(entity.radius)) * linearScale(matrix)
      const start = num(entity.startAngle)
      const end = num(entity.endAngle)
      // 只把弧覆盖的角度范围算进包围盒；整圆外接矩形会让图幅明显偏大。
      const full = Math.PI * 2
      let sweep = end - start
      while (sweep < 0) sweep += full
      while (sweep > full) sweep -= full
      for (const angle of arcExtents(start, sweep)) {
        box.add(c[0] + radius * Math.cos(angle), c[1] - radius * Math.sin(angle))
      }
      out.push({ kind: 'arc', c, radius, start, end, layer })
      return
    }
    case 'ELLIPSE': {
      const c = apply(matrix, ...point(entity.center))
      const major = point(entity.majorAxisEndPoint)
      const radiusX = Math.hypot(major[0], major[1]) * linearScale(matrix)
      const radiusY = radiusX * Math.abs(num(entity.axisRatio, 1))
      const angle = Math.atan2(major[1], major[0])
      box.add(c[0] - radiusX, c[1] - radiusY)
      box.add(c[0] + radiusX, c[1] + radiusY)
      out.push({ kind: 'ellipse', c, radiusX, radiusY, angle, layer })
      return
    }
    case 'LWPOLYLINE':
    case 'POLYLINE2D':
    case 'POLYLINE3D': {
      const closed = (num(entity.flag) & 1) === 1
      polyline(transformVertices(entity.vertices, matrix), closed, box, out, layer)
      return
    }
    case 'SPLINE': {
      const fitPoints = entity.fitPoints
      const source = Array.isArray(fitPoints) && fitPoints.length > 0
        ? fitPoints
        : (entity.controlPoints as unknown[] | undefined) ?? []
      polyline(
        source.map((p) => ({ point: apply(matrix, num((p as Entity).x), num((p as Entity).y)), bulge: 0 })),
        false,
        box,
        out,
        layer,
      )
      return
    }
    case 'SOLID':
    case '3DFACE': {
      const corners = [entity.corner1, entity.corner2, entity.corner3, entity.corner4]
        .filter((p) => p !== undefined && p !== null)
        .map((p) => apply(matrix, ...point(p)))
      if (corners.length < 3) return
      for (const p of corners) box.add(...p)
      out.push({ kind: 'polygon', points: corners, layer })
      return
    }
    case 'POINT': {
      const p = apply(matrix, ...point(entity.position))
      box.add(...p)
      out.push({ kind: 'point', p, layer })
      return
    }
    case 'TEXT':
    case 'ATTRIB':
    case 'ATTDEF': {
      const anchor = entity.startPoint ?? entity.insertionPoint
      const p = apply(matrix, ...point(anchor))
      const raw = String(entity.text ?? entity.defaultValue ?? '').trim()
      if (raw === '') {
        skipped.count += 1
        return
      }
      const text = raw.slice(0, MAX_TEXT)
      const height = Math.abs(num(entity.textHeight, 2.5)) * linearScale(matrix)
      const radians = num(entity.rotation)
      box.add(...p)
      box.add(
        p[0] + Math.cos(radians) * height * text.length * 0.65,
        p[1] - Math.sin(radians) * height * text.length * 0.65 - height,
      )
      out.push({ kind: 'text', p, height, text, radians, layer })
      return
    }
    case 'MTEXT': {
      const p = apply(matrix, ...point(entity.insertionPoint))
      const text = String(entity.text ?? '')
        .replace(/\\[A-Za-z][^;]*;/g, '')
        .replace(/[{}]/g, '')
        .trim()
        .slice(0, MAX_TEXT)
      if (text === '') {
        skipped.count += 1
        return
      }
      const height = Math.abs(num(entity.textHeight, 2.5)) * linearScale(matrix)
      box.add(...p)
      box.add(p[0] + height * text.length * 0.65, p[1] - height * 2)
      out.push({ kind: 'text', p, height, text, radians: num(entity.rotation), layer })
      return
    }
    case 'XLINE':
    case 'RAY': {
      const origin = apply(matrix, ...point(entity.firstPoint))
      const direction = (entity.unitDirection ?? { x: 1, y: 0 }) as Entity
      const hint = apply(matrix, num(direction.x, 1), num(direction.y, 0))
      const base = apply(matrix, 0, 0)
      const dx = hint[0] - base[0]
      const dy = hint[1] - base[1]
      const length = Math.hypot(dx, dy)
      if (length < 1e-9) return
      box.add(...origin)
      out.push({
        kind: 'ray',
        origin,
        dir: [dx / length, dy / length],
        from: entity.type === 'RAY',
        layer,
      })
      return
    }
    case 'LEADER': {
      polyline(transformVertices(entity.vertices, matrix), false, box, out, layer)
      return
    }
    case 'MLINE': {
      const vertices = (entity.vertices as Entity[] | undefined) ?? []
      polyline(
        transformVertices(vertices.map((vertex) => vertex.vertex), matrix),
        false,
        box,
        out,
        layer,
      )
      return
    }
    case 'DIMENSION': {
      const a = apply(matrix, ...point(entity.definitionPoint))
      const b = apply(matrix, ...point(entity.textPoint))
      box.add(...a)
      box.add(...b)
      out.push({ kind: 'line', a, b, layer })
      const label = dimensionLabel(entity)
      if (label !== '') {
        const height = 2.5 * linearScale(matrix)
        box.add(b[0] + height * label.length * 0.65, b[1] + height)
        out.push({ kind: 'text', p: b, height, text: label, radians: num(entity.textRotation), layer })
      }
      return
    }
    case 'TOLERANCE': {
      const p = apply(matrix, ...point(entity.insertionPoint))
      const text = String(entity.text ?? '').trim().slice(0, MAX_TEXT)
      if (text === '') {
        skipped.count += 1
        return
      }
      const height = 2.5 * linearScale(matrix)
      box.add(...p)
      box.add(p[0] + height * text.length * 0.65, p[1] + height)
      out.push({ kind: 'text', p, height, text, radians: 0, layer })
      return
    }
    case 'HATCH':
    case 'WIPEOUT': {
      const boundaries = (entity.boundaryPaths ?? entity.paths ?? []) as Entity[]
      for (const boundary of boundaries) {
        const vertices = boundary.vertices
        if (!Array.isArray(vertices) || vertices.length < 3) continue
        const points = vertices.map((v) => apply(matrix, num((v as Entity).x), num((v as Entity).y)))
        for (const p of points) box.add(...p)
        // 空白擦除用底色填充；填充图案只描边界，避免实心压迫图面。
        if (entity.type === 'WIPEOUT') out.push({ kind: 'wipe', points, layer })
        else out.push({ kind: 'polygon', points, layer, outlineOnly: true })
      }
      return
    }
    case 'SHAPE': {
      const p = apply(matrix, ...point(entity.insertionPoint))
      const size = Math.abs(num(entity.size, 1)) * linearScale(matrix)
      box.add(p[0] - size, p[1] - size)
      box.add(p[0] + size, p[1] + size)
      out.push({ kind: 'circle', c: p, radius: size / 2, layer, faint: true })
      return
    }
    case 'INSERT': {
      // 块内实体保存在 BLOCK_RECORD，按 INSERT 的块名查表。
      const name = String(entity.name ?? '')
      const children = blocks.get(name) ?? (entity.entities as unknown[] | undefined)
      const insertion = point(entity.insertionPoint)
      const local = multiply(
        matrix,
        multiply(
          translation(insertion[0], insertion[1]),
          multiply(rotation(num(entity.rotation)), scaling(num(entity.xScale, 1), num(entity.yScale, 1))),
        ),
      )
      if (Array.isArray(children)) collect(children, local, box, out, depth + 1, skipped, blocks)
      else {
        skipped.count += 1
        skipped.types.add(`INSERT:${name === '' ? '?' : name}`)
      }
      return
    }
    default: {
      skipped.count += 1
      skipped.types.add(String(entity.type ?? 'unknown'))
      return
    }
  }
}

function transformVertices(
  vertices: unknown,
  matrix: Matrix,
): { point: Vec2; bulge: number }[] {
  return ((vertices as Entity[] | undefined) ?? []).map((vertex) => ({
    point: apply(matrix, num(vertex.x), num(vertex.y)),
    bulge: num(vertex.bulge),
  }))
}

/** 弧包围盒需要采样的角度：两个端点，以及区间内经过的四个象限边界。 */
function arcExtents(start: number, sweep: number): number[] {
  const angles = [start, start + sweep]
  for (const quadrant of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, Math.PI * 2]) {
    if (quadrant >= start && quadrant <= start + sweep) angles.push(quadrant)
  }
  return angles
}

function polyline(
  vertices: readonly { point: Vec2; bulge: number }[],
  closed: boolean,
  box: Box,
  out: Drawn[],
  layer: unknown,
): void {
  if (vertices.length === 0) return
  for (const vertex of vertices) box.add(...vertex.point)
  if (vertices.length === 1) {
    out.push({ kind: 'point', p: vertices[0]!.point, layer })
    return
  }
  out.push({ kind: 'polyline', vertices, closed, layer })
}

function dimensionLabel(entity: Entity): string {
  const text = typeof entity.text === 'string' ? entity.text.trim() : ''
  if (text !== '' && text !== '<>') return text.slice(0, 60)
  const measurement = Number(entity.measurement)
  return Number.isFinite(measurement) ? measurement.toFixed(2) : ''
}

// ────────────────────────────── SVG 输出 ──────────────────────────────
function escape(value: unknown): string {
  return String(value).replace(/[<>&]/g, (character) =>
    character === '<' ? '&lt;' : character === '>' ? '&gt;' : '&amp;',
  )
}

function fixed(value: number | undefined): string {
  return Number.isFinite(value) ? (value as number).toFixed(3) : '0'
}

/**
 * 数学坐标 → SVG 坐标的 y 翻转。
 *
 * ## 为什么必须在**输出**层翻，而不是在包围盒里翻
 *
 * DWG/DXF 是 y 轴向上的数学坐标，SVG 是 y 轴向下的屏幕坐标。包围盒按数学坐标算
 * （`minY = -box.maxY - margin` 就是把「数学的 y 区间」折到 SVG 的 viewBox 里），
 * 所以每个输出坐标都要取负。
 *
 * 之前只有 `arcPath` 内部做了 `c[1] - radius*sin` 这一半翻转，而 `line` / `circle` /
 * `polyline` / `text` 直接把数学 y 写进属性 —— 于是视窗框在负半轴、图形全在正半轴，
 * 屏幕上只剩工具条（实测：DXF 实体数正确但图形落在可视区外 200px）。
 * 翻转集中在这四个小函数里，新增实体类型照抄即可，不会再各写一次正负号。
 */
const sy = (y: number): number => -y
const sax = (point: Vec2): Vec2 => [point[0], sy(point[1])]

/**
 * 弧 → SVG 路径。
 *
 * DWG/DXF（含 libredwg 与 dxf-parser）都以**弧度**给出 start/end，且从 start
 * 逆时针扫到 end。SVG 的 y 轴向下，所以用 y 负向把数学坐标翻到屏幕上 ——
 * 数学逆时针在屏幕坐标里仍是逆时针，`sweep-flag` 因此保持 0。
 */
function arcPath(c: Vec2, radius: number, startRadians: number, endRadians: number): string {
  const full = Math.PI * 2
  let sweep = endRadians - startRadians
  while (sweep < 0) sweep += full
  while (sweep > full) sweep -= full
  const at = (angle: number): Vec2 => [c[0] + radius * Math.cos(angle), c[1] - radius * Math.sin(angle)]
  const from = at(startRadians)
  const to = at(startRadians + sweep)
  const large = sweep > Math.PI ? 1 : 0
  return `M${fixed(from[0])} ${fixed(from[1])} A${fixed(radius)} ${fixed(radius)} 0 ${large} 0 ${fixed(to[0])} ${fixed(to[1])}`
}

/** `bulge = tan(θ/4)`，正值表示 WCS 逆时针。 */
function bulgeSegment(from: Vec2, to: Vec2, bulge: number): string {
  const theta = 4 * Math.atan(bulge)
  const chord = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (!(Math.abs(theta) > 1e-6) || chord < 1e-9) return `L${fixed(to[0])} ${fixed(to[1])}`
  const radius = chord / (2 * Math.sin(theta / 2))
  const large = Math.abs(theta) > Math.PI ? 1 : 0
  const sweep = bulge > 0 ? 0 : 1
  return `A${fixed(Math.abs(radius))} ${fixed(Math.abs(radius))} 0 ${large} ${sweep} ${fixed(to[0])} ${fixed(to[1])}`
}

function polylinePath(vertices: readonly { point: Vec2; bulge: number }[], closed: boolean): string {
  const points = vertices.map((vertex) => ({ point: sax(vertex.point), bulge: -vertex.bulge }))
  let path = `M${fixed(points[0]!.point[0])} ${fixed(points[0]!.point[1])}`
  for (let index = 1; index < points.length; index += 1) {
    path += ` ${bulgeSegment(points[index - 1]!.point, points[index]!.point, points[index - 1]!.bulge)}`
  }
  if (closed) {
    const last = points[points.length - 1]!
    path += ` ${bulgeSegment(last.point, points[0]!.point, last.bulge)} Z`
  }
  return path
}

/** 把「数学坐标的多边形顶点」翻成 SVG 路径（`polygon` / `wipe` 共用）。 */
function polygonPath(points: readonly Vec2[], fill: boolean): string {
  const path = points
    .map((p, index) => `${index === 0 ? 'M' : 'L'}${fixed(p[0])} ${fixed(sy(p[1]))}`)
    .join(' ')
  return `<path d="${path} Z" ${fill ? 'fill="#ffffff" stroke="none"' : 'fill="none"'}/>`
}

function draw(entity: Drawn, span: number): string {
  switch (entity.kind) {
    case 'line': {
      const a = sax(entity.a ?? [0, 0])
      const b = sax(entity.b ?? [0, 0])
      return `<line x1="${fixed(a[0])}" y1="${fixed(a[1])}" x2="${fixed(b[0])}" y2="${fixed(b[1])}"/>`
    }
    case 'circle': {
      const c = sax(entity.c ?? [0, 0])
      return `<circle cx="${fixed(c[0])}" cy="${fixed(c[1])}" r="${fixed(entity.radius)}" fill="none"${entity.faint === true ? ' stroke-opacity=".4"' : ''}/>`
    }
    case 'arc': {
      // `arcPath` 内部已按「屏幕 y = c_y − r·sinθ」出点，所以传屏幕坐标的圆心。
      const c = sax(entity.c ?? [0, 0])
      return `<path d="${arcPath(c, entity.radius ?? 0, entity.start ?? 0, entity.end ?? 0)}" fill="none"/>`
    }
    case 'ellipse': {
      const c = sax(entity.c ?? [0, 0])
      // 数学逆时针 → 屏幕顺时针：角度取负。
      const degrees = (-(entity.angle ?? 0) * 180) / Math.PI
      return `<ellipse cx="${fixed(c[0])}" cy="${fixed(c[1])}" rx="${fixed(entity.radiusX)}" ry="${fixed(entity.radiusY)}" fill="none" transform="rotate(${degrees.toFixed(3)} ${fixed(c[0])} ${fixed(c[1])})"/>`
    }
    case 'polyline':
      return `<path d="${polylinePath(entity.vertices ?? [], entity.closed === true)}" fill="none"/>`
    case 'polygon':
      return polygonPath(entity.points ?? [], false)
    case 'wipe':
      return polygonPath(entity.points ?? [], true)
    case 'point': {
      const p = sax(entity.p ?? [0, 0])
      return `<circle cx="${fixed(p[0])}" cy="${fixed(p[1])}" r="0.6" fill="${STROKE}"/>`
    }
    case 'text': {
      const p = sax(entity.p ?? [0, 0])
      const degrees = (-(entity.radians ?? 0) * 180) / Math.PI
      const transform = degrees === 0
        ? ''
        : ` transform="rotate(${degrees.toFixed(3)} ${fixed(p[0])} ${fixed(p[1])})"`
      return `<text x="${fixed(p[0])}" y="${fixed(p[1])}" font-size="${fixed(entity.height)}" fill="${STROKE}" stroke="none"${transform}>${escape(entity.text)}</text>`
    }
    case 'ray': {
      const [dx, dy] = entity.dir ?? [1, 0]
      const origin = sax(entity.origin ?? [0, 0])
      // 方向向量同样翻 y；`from` 是 RAY（只向正方向）与 XLINE（双向）的区别。
      const sdx = dx ?? 1
      const sdy = sy(dy ?? 0)
      const start = entity.from === true
        ? origin
        : [origin[0] - sdx * span, origin[1] - sdy * span] as const
      const end = [origin[0] + sdx * span, origin[1] + sdy * span] as const
      return `<line x1="${fixed(start[0])}" y1="${fixed(start[1])}" x2="${fixed(end[0])}" y2="${fixed(end[1])}" stroke-opacity=".5"/>`
    }
    default:
      return ''
  }
}

export interface DwgRenderResult {
  readonly svg: string
  readonly entityCount: number
  readonly skipped: number
  readonly skippedTypes: readonly string[]
}

/**
 * 渲染一份数据库为 SVG。
 *
 * 模型空间是图纸正文；`database.entities` 可能只包含部分内容，所以优先取
 * `BLOCK_RECORD` 里名为 `*Model_Space` 的那一份。
 */
export function renderDatabase(database: DwgDatabase): DwgRenderResult {
  const box = new Box()
  const entities: Drawn[] = []
  const skipped: Skipped = { count: 0, types: new Set() }

  // 命名块表供 INSERT 展开；模型空间 / 图纸空间自身不是可插入块。
  const blocks = new Map<string, unknown[]>()
  for (const record of database.tables?.BLOCK_RECORD?.entries ?? []) {
    if (typeof record?.name === 'string' && !record.name.startsWith('*') && Array.isArray(record.entities)) {
      blocks.set(record.name, record.entities)
    }
  }

  const modelSpace = (database.tables?.BLOCK_RECORD?.entries ?? []).find(
    (record) => record?.name === '*Model_Space',
  )
  const source = (modelSpace?.entities?.length ?? 0) > 0
    ? modelSpace!.entities
    : database.entities ?? []
  collect(source, IDENTITY, box, entities, 0, skipped, blocks)

  if (box.empty) throw new Error('图纸不含可显示的实体')

  const width = Math.max(box.maxX - box.minX, 1e-6)
  const height = Math.max(box.maxY - box.minY, 1e-6)
  const margin = Math.max(width, height) * 0.02
  const minX = box.minX - margin
  const minY = -box.maxY - margin
  const totalWidth = width + margin * 2
  const totalHeight = height + margin * 2
  const span = Math.hypot(width, height) * 2 || 1000

  const body = entities
    .map((entity) => `<g data-layer="${escape(entity.layer ?? '0')}">${draw(entity, span)}</g>`)
    .join('')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fixed(minX)} ${fixed(minY)} ${fixed(totalWidth)} ${fixed(totalHeight)}" ` +
    `width="${fixed(totalWidth)}" height="${fixed(totalHeight)}" ` +
    `stroke="${STROKE}" stroke-width="${fixed(Math.max(width, height) / 1800)}" ` +
    `stroke-linecap="round" stroke-linejoin="round" font-family="sans-serif">` +
    `<rect x="${fixed(minX)}" y="${fixed(minY)}" width="${fixed(totalWidth)}" height="${fixed(totalHeight)}" fill="#ffffff" stroke="none"/>` +
    body +
    '</svg>'

  return {
    svg,
    entityCount: entities.length,
    skipped: skipped.count,
    skippedTypes: [...skipped.types].slice(0, 12),
  }
}
