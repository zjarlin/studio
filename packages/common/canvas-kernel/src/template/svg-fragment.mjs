// 裸 SVG 片段 → 可渲染的 <svg> 外壳。
//
// 真实场景：AI 描摹出来的图标常常只给一串 `<path d="…"/>`，没有 `<svg>` 根元素
// （用户在「HTML」页签里粘的就是这种内容）。这些标签在 XHTML 里属于未知元素，
// 浏览器一律不画 —— 保存能过、预览却是空白，比报错更难排查。
//
// 所以这里只做一件事：认出「全是一组 SVG 图形、却没有根元素」的片段，
// 按图形自身的包围盒补一个 `<svg viewBox>`，让坐标范围正好铺满图元盒子。
// 混排了 HTML 块（div / span / table…）时不动：那种内容本来就不是纯 SVG，
// 套上 <svg> 只会把 HTML 一起藏掉。
//
// 纯字符串函数，不依赖 DOM，可在 Node 里直接测试。

/**
 * 纯 SVG 图形的标签：出现任意一个才考虑补外壳。
 * 这份名单里的名字在 HTML 里都不存在，所以「有它们、又没有 svg 根」基本可以断定是 SVG 片段。
 * 刻意不含 `image`：HTML 里 `<image>` 会被解析成 img，包成 <svg> 之后又被清洗掉，
 * 就会留下一具空外壳骗过「有没有可见内容」的判定。
 */
const DRAWABLE = /<\s*(?:path|rect|circle|ellipse|line|polygon|polyline|g|text|tspan)\b/i

/** HTML 块级/行内元素：与图形混排时视为「不是纯 SVG」，不补外壳。 */
const HTML_BLOCK = /<\s*(?:div|span|p|table|section|article|ul|ol|li|b|i|strong|em|button|input|label|canvas)\b/i

/** 标签 + 属性串；属性值允许带引号里的 `>`。 */
const TAG = /<\s*([A-Za-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

function readAttrs(text) {
  const attrs = {}
  for (const match of String(text ?? '').matchAll(ATTR)) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? ''
  }
  return attrs
}

function num(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function round(value) {
  return Math.round(value * 100) / 100
}

/**
 * `d` 里的坐标点。只服务于「算包围盒」，所以：
 * 相对命令按当前点累加，H/V 各补一个点，C/S/Q/T 把控制点也计入（略大一点，不会裁掉）。
 * 解析不了就返回空数组，由调用方回落到默认 viewBox。
 */
export function pathPoints(d) {
  const tokens = String(d ?? '').match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)
  if (!tokens) return []
  const points = []
  const push = (x, y) => points.push({ x, y })
  let i = 0
  let command = ''
  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  const next = () => Number(tokens[i++])
  const abs = (x, y, relative) => ({ x: relative ? cx + x : x, y: relative ? cy + y : y })
  const lineTo = (x, y, relative) => {
    const point = abs(x, y, relative)
    cx = point.x
    cy = point.y
    push(cx, cy)
  }
  const curveTo = (pairs, relative) => {
    for (let index = 0; index < pairs; index += 1) {
      const point = abs(next(), next(), relative)
      push(point.x, point.y)
      cx = point.x
      cy = point.y
    }
  }
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++]
    if (!command) break
    const relative = command === command.toLowerCase()
    switch (command.toUpperCase()) {
      case 'M':
        lineTo(next(), next(), relative)
        startX = cx
        startY = cy
        command = relative ? 'l' : 'L'
        break
      case 'L':
        lineTo(next(), next(), relative)
        break
      case 'H': {
        const x = next()
        lineTo(x, relative ? 0 : cy, relative)
        break
      }
      case 'V': {
        const y = next()
        lineTo(relative ? 0 : cx, y, relative)
        break
      }
      case 'C':
        curveTo(3, relative)
        break
      case 'S':
      case 'Q':
        curveTo(2, relative)
        break
      case 'T':
        lineTo(next(), next(), relative)
        break
      case 'A': {
        // rx ry rotation large sweep x y：只有终点影响包围盒（弧鼓出部分忽略，包围盒略小）。
        next()
        next()
        next()
        next()
        next()
        lineTo(next(), next(), relative)
        break
      }
      case 'Z':
        cx = startX
        cy = startY
        command = ''
        break
      default:
        return points
    }
  }
  return points
}

/** 片段里所有图形的包围盒；没有任何可用坐标时返回 null。 */
export function svgFragmentBounds(fragment) {
  const text = String(fragment ?? '')
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const include = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  for (const match of text.matchAll(TAG)) {
    const tag = match[1].toLowerCase()
    const attrs = readAttrs(match[2])
    if (tag === 'path') {
      for (const point of pathPoints(attrs.d)) include(point.x, point.y)
    } else if (tag === 'rect') {
      const x = num(attrs.x)
      const y = num(attrs.y)
      const width = num(attrs.width)
      const height = num(attrs.height)
      include(x, y)
      include(x + width, y + height)
    } else if (tag === 'circle') {
      const cx = num(attrs.cx)
      const cy = num(attrs.cy)
      const r = num(attrs.r)
      include(cx - r, cy - r)
      include(cx + r, cy + r)
    } else if (tag === 'ellipse') {
      const cx = num(attrs.cx)
      const cy = num(attrs.cy)
      const rx = num(attrs.rx)
      const ry = num(attrs.ry)
      include(cx - rx, cy - ry)
      include(cx + rx, cy + ry)
    } else if (tag === 'line') {
      include(num(attrs.x1), num(attrs.y1))
      include(num(attrs.x2), num(attrs.y2))
    } else if (tag === 'polygon' || tag === 'polyline') {
      const values = String(attrs.points ?? '').trim().split(/[\s,]+/).map(Number)
      for (let index = 0; index + 1 < values.length; index += 2) include(values[index], values[index + 1])
    } else if (tag === 'text' || tag === 'tspan') {
      include(num(attrs.x), num(attrs.y))
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  if (maxX - minX < 1e-6 && maxY - minY < 1e-6) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * 给「只有图形、没有根元素」的片段补上 `<svg viewBox>`。
 * 已经有 `<svg>`、或混排了 HTML、或根本没有图形时原样返回。
 *
 * @param {string} fragment 已去掉文档外壳的片段
 * @param {{ width?: number, height?: number }} size 图元盒子尺寸，用于算不出包围盒时的兜底 viewBox
 */
export function wrapBareSvgFragment(fragment, { width = 128, height = 128 } = {}) {
  const text = String(fragment ?? '')
  if (!text.trim()) return text
  if (/<\s*svg\b/i.test(text)) return text
  if (!DRAWABLE.test(text) || HTML_BLOCK.test(text)) return text
  // <style> 与 <script> 提到外壳外面：样式本来就在文档级生效（塞进 <svg> 内部会让
  // `body` / `html` 选择器落到 SVG 子树里，反而丢掉页面级样式）；脚本放外壳之后，
  // 既不属于 SVG 子树，执行时图形也已经就位。
  const styles = []
  const scripts = []
  const graphics = text
    .replace(/<style\b[^>]*>[\s\S]*?<\/\s*style\s*>/gi, (block) => {
      styles.push(block)
      return ''
    })
    .replace(/<script\b[^>]*>[\s\S]*?<\/\s*script\s*>/gi, (block) => {
      scripts.push(block)
      return ''
    })
  if (!DRAWABLE.test(graphics)) return text
  // 带插值或指令的片段坐标还不是最终值（`{{ x }}`、`:cx="..."`、v-for 复制出来的图形），
  // 这时按源码算出来的包围盒是错的，直接用图元盒子当 viewBox 更稳。
  const dynamic = /\{\{|\bv-(?:for|if|show|bind|model|html|text)\b|\s[:@][\w-]+\s*=/.test(graphics)
  const bounds = dynamic ? null : svgFragmentBounds(graphics)
  const padding = bounds ? Math.max(bounds.width, bounds.height) * 0.02 : 0
  const viewBox = bounds
    ? `${round(bounds.x - padding)} ${round(bounds.y - padding)} ` +
      `${round(bounds.width + padding * 2)} ${round(bounds.height + padding * 2)}`
    : `0 0 ${round(width)} ${round(height)}`
  return (
    `${styles.join('')}<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ` +
    `preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:100%">` +
    `${graphics}</svg>${scripts.join('')}`
  )
}
