/**
 * DXF 解析适配器。
 *
 * ## 为什么不用 libredwg 读 DXF
 *
 * 随包发布的 libredwg WebAssembly 构建只编译了 DWG 读取（对 DXF 始终返回空指针，
 * 最小合法 DXF 也一样 —— 旧插件实测结论）。而 DXF 是公开的文本格式，用
 * `dxf-parser` 直接解析更可靠。这里把它的输出**归一成与 libredwg 相同的
 * `DwgDatabase` 形状**，于是 `dwg-render.ts` 只认一种输入。
 *
 * ## 覆盖范围（明确写下来，因为它小于 DWG 路径）
 *
 * `dxf-parser` 解析 LINE / CIRCLE / ARC / ELLIPSE / LWPOLYLINE / POLYLINE / SPLINE /
 * TEXT / MTEXT / ATTDEF / INSERT / POINT / SOLID / 3DFACE / DIMENSION / VERTEX；
 * HATCH / WIPEOUT / XLINE / RAY / MLINE 等会在解析阶段被丢弃。渲染器会把不认识的
 * 类型统计进「跳过 N 个实体」，用户能看到差异而不是空白。
 */
import DxfParser from 'dxf-parser'

type Entity = Record<string, unknown>

/** 与 `dwg-render.ts` 共用的最小数据库形状。 */
export interface CadDatabase {
  readonly header: Record<string, unknown>
  readonly entities: unknown[]
  readonly tables: {
    readonly LAYER: { readonly entries: { name: string }[] }
    readonly BLOCK_RECORD: { readonly entries: { name: string; entities: unknown[] }[] }
  }
}

const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const point = (value: unknown): { x: number; y: number; z: number } => {
  const source = value as { x?: unknown; y?: unknown; z?: unknown } | undefined
  return { x: num(source?.x), y: num(source?.y), z: num(source?.z) }
}

/**
 * 把 DXF 文本解析成渲染器可用的数据库结构。
 *
 * 顶层 `entities` 优先取 `*Model_Space` 块（图纸正文在那里），没有再退回
 * `dxf.entities`（有些导出器只填这一个）。
 */
export function parseDxf(source: string): CadDatabase {
  const dxf = new DxfParser().parse(source)
  if (dxf === null) throw new Error('DXF 为空或无法解析')

  const blocks = new Map<string, Entity[]>()
  for (const [name, block] of Object.entries(dxf.blocks ?? {})) {
    const entries = (block as unknown as { entities?: unknown }).entities
    if (Array.isArray(entries) && entries.length > 0) blocks.set(name, entries as Entity[])
  }

  const modelSpace = blocks.get('*Model_Space') ?? []
  const source_ = modelSpace.length > 0 ? modelSpace : ((dxf.entities as unknown) as Entity[] | undefined) ?? []
  const entities = source_.map((entity) => convert(entity, blocks)).filter((item) => item !== null)

  /**
   * 图层表：先取 `TABLES/LAYER` 的声明，再补实体上出现过的名字。
   *
   * 只取前者会让「有图层信息的图纸」报 `图层 0 个` —— 很多导出器（含 AutoCAD 的
   * 「最小 DXF」选项）不写 LAYER 表，但每个实体的组码 8 都带着图层名。
   * 渲染器的图层开关是按 `<g data-layer>` 扫的，所以两边口径一致才有意义。
   */
  const layers = new Map<string, { name: string }>()
  const tables = (dxf.tables as { layer?: { layers?: Record<string, { name?: string }> } } | undefined)
  for (const table of Object.values(tables?.layer?.layers ?? {})) {
    if (typeof table?.name === 'string') layers.set(table.name, { name: table.name })
  }
  for (const entity of entities) {
    const name = entity?.layer
    if (typeof name === 'string' && name !== '') layers.set(name, { name })
  }

  return {
    header: {},
    entities,
    tables: {
      LAYER: { entries: [...layers.values()] },
      BLOCK_RECORD: {
        entries: [
          { name: '*Model_Space', entities },
          ...[...blocks.entries()].map(([name, items]) => ({
            name,
            entities: items.map((entity) => convert(entity, blocks)).filter((item) => item !== null),
          })),
        ],
      },
    },
  }
}

/** 单个实体归一。返回 `null` 表示这个实体缺关键几何，交给渲染器统计。 */
function convert(raw: Entity | undefined, blocks: ReadonlyMap<string, Entity[]>): Entity | null {
  const type = raw?.type
  if (raw === undefined || typeof type !== 'string') return null
  const entity = raw
  const base: Entity = { layer: entity.layer, type: normalizeType(type), name: entity.name }
  switch (type) {
    case 'LINE': {
      const vertices = (entity.vertices as unknown[] | undefined) ?? []
      const [start, end] = vertices
      if (start === undefined || end === undefined) return null
      return { ...base, startPoint: point(start), endPoint: point(end) }
    }
    case 'CIRCLE':
      return { ...base, center: point(entity.center), radius: num(entity.radius) }
    case 'ARC': {
      // dxf-parser 把 DXF 的角度统一换算成弧度，与本渲染器的通用约定一致，直接透传。
      const start = num(entity.startAngle)
      const end = typeof entity.angleLength === 'number' && Number.isFinite(entity.angleLength)
        ? start + entity.angleLength
        : num(entity.endAngle)
      return {
        ...base,
        center: point(entity.center),
        radius: num(entity.radius),
        startAngle: start,
        endAngle: end,
      }
    }
    case 'ELLIPSE':
      return {
        ...base,
        center: point(entity.center),
        majorAxisEndPoint: point(entity.majorAxisEndPoint),
        axisRatio: num(entity.axisRatio, 1),
      }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const raw = (entity.vertices as { x?: unknown; y?: unknown; bulge?: unknown }[] | undefined) ?? []
      const vertices = raw.filter(
        (v) => typeof v?.x === 'number' && Number.isFinite(v.x) && typeof v?.y === 'number' && Number.isFinite(v.y),
      )
      if (vertices.length === 0) return null
      return {
        ...base,
        type: 'LWPOLYLINE',
        flag: entity.shape ? 1 : 0,
        vertices: vertices.map((v) => ({ x: num(v.x), y: num(v.y), bulge: num(v.bulge) })),
      }
    }
    case 'SPLINE': {
      const fitPoints = entity.fitPoints as unknown[] | undefined
      const controlPoints = entity.controlPoints as unknown[] | undefined
      const points = fitPoints !== undefined && fitPoints.length > 0 ? fitPoints : controlPoints ?? []
      return { ...base, type: 'SPLINE', fitPoints: points.map(point), controlPoints: [] }
    }
    case 'TEXT':
    case 'ATTRIB':
    case 'ATTDEF':
      return {
        ...base,
        type: type === 'ATTRIB' || type === 'ATTDEF' ? 'ATTDEF' : 'TEXT',
        startPoint: point(entity.startPoint),
        textHeight: num(entity.textHeight, 2.5),
        text: String(entity.text ?? ''),
        rotation: num(entity.rotation),
      }
    case 'MTEXT': {
      // DXF 用 `\P` 表示换行：渲染器画单行，先换成换行符交给文本处理。
      const text = String(entity.text ?? '').replace(/\\P/gi, '\n')
      return {
        ...base,
        type: 'MTEXT',
        insertionPoint: point(entity.position),
        textHeight: num(entity.height, 2.5),
        text,
        rotation: num(entity.rotation),
      }
    }
    case 'INSERT':
      return {
        ...base,
        insertionPoint: point(entity.position),
        xScale: num(entity.xScale, 1),
        yScale: num(entity.yScale, 1),
        rotation: num(entity.rotation),
      }
    case 'POINT':
      return { ...base, position: point(entity.position) }
    case 'SOLID': {
      const corners = ((entity.points as unknown[]) ?? []).map(point)
      if (corners.length < 3) return null
      return { ...base, corner1: corners[0], corner2: corners[1], corner3: corners[2], corner4: corners[3] }
    }
    case '3DFACE': {
      const corners = ((entity.vertices ?? entity.points) as unknown[] ?? []).map(point)
      if (corners.length < 3) return null
      return { ...base, corner1: corners[0], corner2: corners[1], corner3: corners[2], corner4: corners[3] }
    }
    case 'DIMENSION': {
      const label = String(entity.text ?? '').trim()
      const measurement = Number(entity.actualMeasurement)
      return {
        ...base,
        definitionPoint: point(entity.anchorPoint),
        textPoint: point(entity.middleOfText ?? entity.anchorPoint),
        text: label !== '' && label !== '<>' ? label : '',
        measurement: Number.isFinite(measurement) ? measurement : undefined,
      }
    }
    default:
      // 其它实体交给渲染器按类型名统计并跳过。
      return { ...base }
  }
}

function normalizeType(type: string): string {
  return type === 'POLYLINE' ? 'LWPOLYLINE' : type
}
