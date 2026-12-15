/**
 * CAD → SVG 底图。
 *
 * 为什么需要这条路径：场景模型的上限是 500 个对象（`validateScene`），而一张真实
 * 工艺流程图动辄数千到数万个实体（本仓验收用的 1.8 MiB DWG 解出 9043 个顶层实体、
 * 块展开后三万余）。把它们逐个变成可编辑图元既超过上限，也会让选择/命中测试不可用。
 *
 * 这里复用与 `importDxf` **完全相同**的块展开、阵列、矩阵与圆弧折线采样，只把输出
 * 换成一条 SVG：底图不参与对象计数、不可选中，用户在其上另行摆放可绑定的设备图元。
 * 因此两条路径的几何必须逐点一致 —— `collectDxfItems` 是唯一实现，禁止在这里重写。
 *
 * ## 为什么还要做简化
 *
 * 一张 12.6 m × 1.2 m 的工艺图有 36 万个采样点。按 2 位小数逐点输出是 7.4 MB，
 * base64 后接近 10 MB，而画面资产的上限是 **4 MiB**（`ASSET_LIMIT_BYTES`）——
 * 用户点保存只会得到「内容过大」，看起来就像导入没生效。
 *
 * 底图是给屏幕看的，不是测绘数据：
 * - 折线按 RDP 以 **0.35 px**（相对输出画布）抽稀，1:1 视口下误差不到半像素；
 * - 坐标取整到像素，路径属性提到 `<path>` 上一次写完；
 * - 完全落在视口外的图元（真实图纸里常见远飞的散落块）直接丢弃。
 *
 * 100% 视口下肉眼无差，同一张图从 7.4 MB 降到约 0.7 MB；放大到 4 倍时最坏偏差
 * 约 1.4 px，仍远小于线宽。
 */
import { CadImportError } from './index.mjs'
import { collectDxfItems } from './index.mjs'
import { bounds } from './geometry.mjs'

/** 折线抽稀容差（输出画布像素）。见文件头「为什么还要做简化」。 */
const SIMPLIFY_TOLERANCE = 0.35

const escapeXml = (value) => String(value).replace(/[<>&"]/g, (character) =>
  character === '<' ? '&lt;' : character === '>' ? '&gt;' : character === '&' ? '&amp;' : '&quot;'
)

/**
 * 视口包围盒按点的分位裁剪，而不是取所有实体的 min/max。
 *
 * 真实 CAD 图里常有远离图面的飞点（本仓验收图里「冷冻盐水」「图层1」两层就有
 * x 到 79 万、y 到 55 万的散落实体，而主体在 39.3 万–40.6 万）。用全量 min/max
 * 会让主体缩成左下角的一条细线 —— 用户看到的就是「导入成功但画布上啥都没有」。
 *
 * 只有当全量范围明显大于分位范围（>1.5 倍）时才裁：正常图纸的 0.1% 分位与
 * 极值几乎重合，不会切掉图框。
 */
function viewportBounds(items) {
    const xs = []
    const ys = []
    for (const item of items) {
        for (const point of item.points) {
            xs.push(point.x)
            ys.push(point.y)
        }
    }
    const all = bounds(items.flatMap((item) => item.points))
    if (xs.length < 100) return all
    xs.sort((a, b) => a - b)
    ys.sort((a, b) => a - b)
    const at = (list, ratio) => list[Math.min(list.length - 1, Math.max(0, Math.floor((list.length - 1) * ratio)))]
    const trimmed = {
        minX: at(xs, 0.001),
        maxX: at(xs, 0.999),
        minY: at(ys, 0.001),
        maxY: at(ys, 0.999)
    }
    const fullSpan = Math.hypot(all.maxX - all.minX, all.maxY - all.minY)
    const trimSpan = Math.hypot(trimmed.maxX - trimmed.minX, trimmed.maxY - trimmed.minY)
    return fullSpan > trimSpan * 1.5 ? trimmed : all
}

/** 点到线段的平方距离；RDP 只用比较大小，不开方。 */
function distanceSq(point, start, end) {
    const dx = end.x - start.x
    const dy = end.y - start.y
    if (dx === 0 && dy === 0) {
        const px = point.x - start.x
        const py = point.y - start.y
        return px * px + py * py
    }
    const ratio = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)))
    const px = point.x - (start.x + ratio * dx)
    const py = point.y - (start.y + ratio * dy)
    return px * px + py * py
}

/** Ramer–Douglas–Peucker：保留首尾，按容差丢弃共线/近共线的中间点。 */
export function simplifyPoints(points, tolerance = SIMPLIFY_TOLERANCE) {
    if (points.length <= 2 || tolerance <= 0) return points
    const keep = new Uint8Array(points.length)
    keep[0] = 1
    keep[points.length - 1] = 1
    const limit = tolerance * tolerance
    const stack = [[0, points.length - 1]]
    while (stack.length) {
        const [first, last] = stack.pop()
        if (last - first < 2) continue
        let farthest = -1
        let index = -1
        for (let cursor = first + 1; cursor < last; cursor++) {
            const distance = distanceSq(points[cursor], points[first], points[last])
            if (distance > farthest) {
                farthest = distance
                index = cursor
            }
        }
        if (farthest > limit) {
            keep[index] = 1
            stack.push([first, index], [index, last])
        }
    }
    return points.filter((_, index) => keep[index] === 1)
}

/**
 * @param {string} text 归一化后的 ASCII DXF
 * @param {{
 *   layers?: string[],
 *   width?: number,
 *   height?: number,
 *   stroke?: string,
 *   textFill?: string,
 *   viewport?: { minX: number, maxX: number, minY: number, maxY: number }
 * }} [options]
 *   `viewport` 是模型空间里的裁剪框（通常是自动识别出的一张 A1 图幅）。不传时按
 *   分位包围盒铺满整张图；多图幅图纸建议传单幅，否则整张图会缩成一条细线。
 * @returns {{ svg: string, width: number, height: number, layers: import('./index.mjs').CadLayer[], units: import('./index.mjs').CadUnits, warnings: string[] }}
 */
export function renderCadSvg(text, options = {}) {
    const width = options.width ?? 1600
    const height = options.height ?? 1000
    if (![width, height].every((v) => Number.isFinite(v) && v >= 320 && v <= 8192)) {
        throw new CadImportError('canvasSize', '画布宽高必须为 320–8192。')
    }
    const viewport = options.viewport
        ? {
              minX: Math.min(options.viewport.minX, options.viewport.maxX),
              maxX: Math.max(options.viewport.minX, options.viewport.maxX),
              minY: Math.min(options.viewport.minY, options.viewport.maxY),
              maxY: Math.max(options.viewport.minY, options.viewport.maxY)
          }
        : undefined
    const { items, layers, units, warnings } = collectDxfItems(text, {
        layers: options.layers,
        maxObjects: Infinity,
        viewport
    })
    if (!items.length) {
        throw new CadImportError('empty', '所选图层中没有可导入图形，请检查图层或将不支持的对象分解后重试。')
    }
    const stroke = options.stroke ?? '#94a3b8'
    const textFill = options.textFill ?? '#e2e8f0'
    const padding = viewport ? 0 : 32
    const extent = viewport ?? viewportBounds(items)
    const scale = Math.min(
        (width - padding * 2) / Math.max(extent.maxX - extent.minX, 1e-9),
        (height - padding * 2) / Math.max(extent.maxY - extent.minY, 1e-9)
    )
    const tx = (x) => padding + (x - extent.minX) * scale
    const ty = (y) => padding + (extent.maxY - y) * scale
    // 画布外 16 px 之外的图元不再输出：既省体积，也避免飞出画布的路径带一长串
    // 坐标把整条 `d` 撑大。底图本来就会被 viewBox 裁掉，丢掉不改变可见结果。
    const outside = (box, margin = 16) =>
        box.maxX < -margin || box.minX > width + margin || box.maxY < -margin || box.minY > height + margin
    const paths = []
    const texts = []
    for (const item of items) {
        if (item.text !== undefined) {
            const at = item.points[0]
            const size = Math.max(0.1, Math.min(512, (item.size ?? 16) * scale))
            const x = tx(at.x)
            const y = ty(at.y)
            if (outside({ minX: x, maxX: x + size * 0.65 * Math.max(1, item.text.length), minY: y - size, maxY: y + size })) continue
            texts.push(
                `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size.toFixed(2)}">${escapeXml(item.text)}</text>`
            )
            continue
        }
        const points = item.points.map((point) => ({ x: tx(point.x), y: ty(point.y) }))
        const box = bounds(points)
        if (outside(box)) continue
        const simplified = simplifyPoints(points)
        let data = ''
        for (let index = 0; index < simplified.length; index++) {
            const point = simplified[index]
            data += `${index === 0 ? 'M' : 'L'}${Math.round(point.x)} ${Math.round(point.y)}`
        }
        paths.push(data)
    }
    const body = paths.length
        ? `<path fill="none" stroke="${stroke}" stroke-width="1" d="${paths.join('')}"/>`
        : ''
    const labels = texts.length
        ? `<g font-family="sans-serif" fill="${textFill}">${texts.join('')}</g>`
        : ''
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}${labels}</svg>`
    return { svg, width, height, layers, units, warnings }
}
