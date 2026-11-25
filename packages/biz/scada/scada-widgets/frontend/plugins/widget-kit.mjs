import { renderSymbolTemplate } from '@studio/common/components/canvas-kernel/frontend/template/symbol-template.mjs'

// 模板图元工具包：组合控件与基础控件共用同一套声明式几何，
// 保证属性面板、缩略图与 SVG 导出读到的是同一种 parts 结构。

export const property = (key, label, kind, value, group = '内容') => ({
    key,
    label,
    kind,
    default: value,
    group
})
export const text = (key, label, value, group = '内容') => property(key, label, 'text', value, group)
export const color = (key, label, value, group = '外观') => property(key, label, 'color', value, group)
export const boolean = (key, label, value, group = '内容') => property(key, label, 'boolean', value, group)
export const number = (key, label, value, group = '内容') => property(key, label, 'number', value, group)

/** 中性示例色：浅色卡片 + 蓝灰文字，适合直接放到深色或浅色画布上。 */
export const common = [
    color('background', '背景', '#ffffff'),
    color('borderColor', '边框与分隔线', '#e4e7ed'),
    color('textColor', '主文字', '#303133'),
    color('mutedColor', '辅助文字', '#909399'),
    color('accentColor', '强调色', '#2f7cf6')
]

// 字面量颜色走静态属性，参数引用走 :attr 动态绑定；模板据此区分是否需要求值。
const LITERAL_PAINT = /^(?:#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i
export const paint = (name, value) =>
    value === 'none' || LITERAL_PAINT.test(String(value))
        ? `${name}="${value}"`
        : `:${name}="${value}"`

export const rect = (x, y, width, height, fill, radius = 0, stroke = '', strokeWidth = 0) => {
    const corner = radius ? ` rx="${radius}"` : ''
    const border = stroke ? ` ${paint('stroke', stroke)} stroke-width="${strokeWidth}"` : ''
    return `<rect x="${x}" y="${y}" width="${width}" height="${height}"${corner} ${paint('fill', fill)}${border}/>`
}
export const line = (x1, y1, x2, y2, stroke = 'borderColor', width = 1) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${paint('stroke', stroke)} stroke-width="${width}"/>`
export const path = (d, fill = 'none', stroke = '', strokeWidth = 0) =>
    `<path d="${d}" ${paint('fill', fill)}${stroke ? ` ${paint('stroke', stroke)} stroke-width="${strokeWidth}"` : ''}/>`
export const label = (x, y, content, fill = 'textColor', size = 12) =>
    `<text x="${x}" y="${y}" font-size="${size}" ${paint('fill', fill)}>${content}</text>`
export const dot = (cx, cy, fill = 'accentColor', r = 4) =>
    `<circle cx="${cx}" cy="${cy}" r="${r}" ${paint('fill', fill)}/>`

// 角度几何：表盘、旋钮、环形进度的刻度与指针在模板外算成常量，
// 因为表达式白名单里没有 cos/sin。0° 指向正上方，顺时针为正。

/** 坐标保留两位：极坐标算出的刻度与指针端点不需要更高精度。 */
export const round2 = (value) => Math.round(value * 100) / 100

/** 极坐标取点：[x, y]。 */
export const polar = (cx, cy, radius, degree) => {
    const radian = (degree * Math.PI) / 180
    return [round2(cx + radius * Math.sin(radian)), round2(cy - radius * Math.cos(radian))]
}

/** 弧形路径：跨过 180° 时 large-arc 必须置 1，否则 SVG 会画成小弧。 */
export const arcPath = (cx, cy, radius, from, to) => {
    const [x1, y1] = polar(cx, cy, radius, from)
    const [x2, y2] = polar(cx, cy, radius, to)
    const large = Math.abs(to - from) > 180 ? 1 : 0
    return `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2}`
}

/**
 * 扇形路径：从圆心拉到弧起点，走弧，再闭合。
 * 扇区（饼图）与弧线（圆环）共用同一套极坐标，区别只在要不要连圆心。
 */
export const wedgePath = (cx, cy, radius, from, to) => {
    const [x1, y1] = polar(cx, cy, radius, from)
    const [x2, y2] = polar(cx, cy, radius, to)
    const large = Math.abs(to - from) > 180 ? 1 : 0
    return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`
}

/**
 * 圆环扇段：外弧顺时针过去、内弧逆时针回来，形成一段「甜甜圈切片」。
 * 分段进度环（百分比拨盘、档位环）用它，避免用两个整圆硬叠出来。
 */
export const ringWedgePath = (cx, cy, inner, outer, from, to) => {
    const [x1, y1] = polar(cx, cy, inner, from)
    const [x2, y2] = polar(cx, cy, outer, from)
    const [x3, y3] = polar(cx, cy, outer, to)
    const [x4, y4] = polar(cx, cy, inner, to)
    const large = Math.abs(to - from) > 180 ? 1 : 0
    return `M ${x1} ${y1} L ${x2} ${y2} A ${outer} ${outer} 0 ${large} 1 ${x3} ${y3} ` +
        `L ${x4} ${y4} A ${inner} ${inner} 0 ${large} 0 ${x1} ${y1} Z`
}

/** 图元声明：属性默认值同时作为模板参数，节点 config 覆盖后重新求值。 */
export const createSymbol = ({ category, id, name, width, height, source, properties }) => {
    const defaults = Object.fromEntries(properties.map(item => [item.key, item.default]))
    return {
        id,
        name,
        category,
        width,
        height,
        ports: [],
        properties,
        parts: renderSymbolTemplate(source, defaults),
        template: {
            source,
            parameters: properties.map(item => ({ name: item.key, type: typeof item.default, value: item.default }))
        }
    }
}
