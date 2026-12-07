import { describe, expect, test } from 'bun:test'
import { parseDxf } from '../frontend/viewers/dxf.ts'
import { renderDatabase } from '../frontend/viewers/dwg-render.ts'

/**
 * CAD 渲染的两个纯函数（`dxf.ts` 归一、`dwg-render.ts` 出 SVG）。
 *
 * ## 为什么要专门钉 y 轴
 *
 * DWG/DXF 是 y 向上的数学坐标，SVG 是 y 向下的屏幕坐标。旧插件只在 `arcPath` 里做
 * 了一半翻转（弧的采样点），其余实体直接把数学 y 写进属性 —— 于是 viewBox 落在
 * 负半轴、图形全在正半轴，屏幕上只剩工具条。这条**没有类型能拦**（都是 `number`
 * 属性），只有断言「输出坐标在 viewBox 内」才拦得住。
 *
 * ## 为什么断言字符串而不是截图
 *
 * 这一层只负责「几何进 → 路径出」。浏览器里的可视区、滚动、缩放由 DOM 决定，
 * 在 `docs/formats.e2e.mjs` 用真浏览器验；这里钉的是坐标本身的符号与范围，
 * 失败时能一句话指出是哪类实体。
 */

const DXF = [
  '0', 'SECTION', '2', 'HEADER', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '8', '0', '10', '0.0', '20', '0.0', '11', '100.0', '21', '100.0',
  '0', 'CIRCLE', '8', 'walls', '10', '50.0', '20', '50.0', '40', '25.0',
  '0', 'ARC', '8', 'walls', '10', '0.0', '20', '0.0', '40', '10.0', '50', '0.0', '51', '90.0',
  '0', 'TEXT', '8', 'notes', '10', '10.0', '20', '10.0', '40', '5.0', '1', 'Hello CAD',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\n')

/** 从 SVG 字符串里取 viewBox 的四个数。 */
function viewBoxOf(svg: string): [number, number, number, number] {
  const match = /viewBox="([^"]+)"/.exec(svg)
  if (match === null) throw new Error('SVG 没有 viewBox')
  const numbers = match[1]!.trim().split(/\s+/).map(Number)
  return [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!]
}

/** 取所有 `x` / `y` / `cx` / `cy` 属性值（用来断言它们落在 viewBox 内）。 */
function coordinatesOf(svg: string): { x: number[]; y: number[] } {
  const x: number[] = []
  const y: number[] = []
  for (const match of svg.matchAll(/\b(x1|x2|cx|x)="(-?[\d.]+)"/g)) x.push(Number(match[2]))
  for (const match of svg.matchAll(/\b(y1|y2|cy|y)="(-?[\d.]+)"/g)) y.push(Number(match[2]))
  return { x, y }
}

describe('parseDxf', () => {
  test('实体归一：LINE / CIRCLE / ARC / TEXT 都能画', () => {
    const database = parseDxf(DXF)
    const entities = database.entities as { type: string }[]
    expect(entities.map((entity) => entity.type)).toEqual(['LINE', 'CIRCLE', 'ARC', 'TEXT'])
  })

  test('图层表补上「实体上出现、但 TABLES 里没声明」的名字', () => {
    // 这份 DXF 刻意不写 `TABLES/LAYER` —— 很多导出器的「最小 DXF」就是这样。
    // 只读 LAYER 表会让页面报「图层 0 个」，而图层开关按 `<g data-layer>` 扫，
    // 两边口径必须一致。
    const database = parseDxf(DXF)
    const layers = database.tables.LAYER.entries.map((entry) => entry.name).sort()
    expect(layers).toEqual(['0', 'notes', 'walls'])
  })

  test('空 DXF 抛错而不是回空数据库', () => {
    expect(() => parseDxf('')).toThrow()
  })
})

describe('renderDatabase', () => {
  test('数学坐标翻到屏幕上：所有绘制坐标都落在 viewBox 内', () => {
    const result = renderDatabase(parseDxf(DXF))
    const [minX, minY, width, height] = viewBoxOf(result.svg)
    const maxX = minX + width
    const maxY = minY + height
    const { x, y } = coordinatesOf(result.svg)
    expect(x.length).toBeGreaterThan(0)
    expect(y.length).toBeGreaterThan(0)
    for (const value of x) {
      expect(value).toBeGreaterThanOrEqual(minX)
      expect(value).toBeLessThanOrEqual(maxX)
    }
    for (const value of y) {
      expect(value).toBeGreaterThanOrEqual(minY)
      expect(value).toBeLessThanOrEqual(maxY)
    }
  })

  test('y 翻转：数学里的 y=100 顶点出现在 viewBox 顶部（SVG 的 y 为负半轴）', () => {
    const result = renderDatabase(parseDxf(DXF))
    // LINE 从 (0,0) 到 (100,100)：翻转后 y2 应为 -100。
    const line = /<line x1="0\.000" y1="(-?0\.000)" x2="100\.000" y2="(-?[\d.]+)"/.exec(result.svg)
    expect(line).not.toBeNull()
    expect(Number(line![2])).toBeCloseTo(-100, 3)
  })

  test('每个实体单独包一层 `g[data-layer]`（图层开关与文字搜索的挂点）', () => {
    const result = renderDatabase(parseDxf(DXF))
    const layers = [...result.svg.matchAll(/<g data-layer="([^"]+)">/g)].map((match) => match[1])
    expect(layers).toEqual(['0', 'walls', 'walls', 'notes'])
  })

  test('解析信息：实体数与图层数对得上', () => {
    const result = renderDatabase(parseDxf(DXF))
    expect(result.entityCount).toBe(4)
    expect(result.skipped).toBe(0)
  })

  test('没有可显示实体时报错（不是画一张空白）', () => {
    expect(() => renderDatabase({ header: {}, entities: [], tables: { LAYER: { entries: [] }, BLOCK_RECORD: { entries: [] } } }))
      .toThrow('不含可显示的实体')
  })
})
