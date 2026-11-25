// SVG 颜色 → 图元调色板 token。
//
// 图元只存语义色（none/body/outline/muted/accent/accentDim/warm），而 AI 与设计工具
// 产出的 SVG 写的是十六进制 / rgb() / 关键字。这里按「看起来是什么」归类，
// 不按某个主题的 RGB 最近邻——深色与浅色两套主题里同一 token 的实际色值不同。

/** 调色板 token；与 JVM 的 SYMBOL_PALETTE 保持同一份取值。 */
export const SVG_SYMBOL_PALETTE = ['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm']

const NAMED_COLORS = {
  black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0',
  red: '#ff0000', maroon: '#800000', orange: '#ffa500', yellow: '#ffff00', olive: '#808000',
  lime: '#00ff00', green: '#008000', teal: '#008080', cyan: '#00ffff', aqua: '#00ffff',
  blue: '#0000ff', navy: '#000080', purple: '#800080', magenta: '#ff00ff', fuchsia: '#ff00ff',
  pink: '#ffc0cb', brown: '#a52a2a', gold: '#ffd700', steelblue: '#4682b4', royalblue: '#4169e1',
  skyblue: '#87ceeb', lightgray: '#d3d3d3', darkgray: '#a9a9a9', dimgray: '#696969'
}

const colorCache = new Map()

/**
 * 任意 CSS 颜色 → 调色板 token。
 *
 * 规则按「语义」而不是按主题取最近色：主题有深/浅两套，同一 token 在两边取值不同，
 * 所以用 HSV 判定——饱和色按色相归强调色，灰阶按明度归 body/muted/outline。
 */
export function mapColor(value) {
  if (value === undefined || value === null || value === '') return undefined
  const text = String(value).trim()
  const key = text.toLowerCase()
  if (colorCache.has(key)) return colorCache.get(key)
  const token = classifyColor(text)
  colorCache.set(key, token)
  return token
}

function classifyColor(text) {
  const lower = text.toLowerCase()
  if (lower === 'none' || lower === 'transparent') return 'none'
  if (lower === 'currentcolor' || lower === 'inherit') return 'outline'
  if (SVG_SYMBOL_PALETTE.includes(lower)) return lower
  const rgb = parseColor(lower)
  if (!rgb) return 'outline'
  const { r, g, b, a } = rgb
  if (a === 0) return 'none'
  const { h, s, v } = rgbToHsv(r, g, b)
  // 深色一律当墨色：深蓝 #0f172a 这类「看起来是黑」的颜色应该映射成轮廓而不是强调色。
  if (v <= 0.3) return 'outline'
  // 无彩判断用「最大最小通道差」而不是饱和度：slate 色（#64748b）饱和度不低，
  // 但通道差很小，视觉上仍是灰，应归 body/muted/outline 而不是强调色。
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255
  if (chroma <= 0.18 || s <= 0.12) {
    if (v >= 0.88) return 'body'
    if (v >= 0.45) return 'muted'
    return 'outline'
  }
  if (h < 65 || h >= 300) return 'warm'
  if (h >= 175 && h < 300) return v >= 0.62 ? 'accent' : 'accentDim'
  return v >= 0.6 ? 'accent' : 'accentDim'
}

function parseColor(text) {
  if (text.startsWith('#')) {
    const hex = text.slice(1)
    if (hex.length === 3 || hex.length === 4) {
      const [r, g, b, a] = [...hex].map((ch) => Number.parseInt(ch + ch, 16))
      return { r, g, b, a: a === undefined ? 1 : a / 255 }
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16)
      const g = Number.parseInt(hex.slice(2, 4), 16)
      const b = Number.parseInt(hex.slice(4, 6), 16)
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1
      return Number.isFinite(r + g + b + a) ? { r, g, b, a } : undefined
    }
    return undefined
  }
  const functional = /^rgba?\(([^)]+)\)$/.exec(text)
  if (functional) {
    const parts = functional[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] }
    }
    return undefined
  }
  const named = NAMED_COLORS[text]
  return named ? parseColor(named) : undefined
}

function rgbToHsv(r, g, b) {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  let h = 0
  if (delta > 0) {
    if (max === red) h = 60 * (((green - blue) / delta) % 6)
    else if (max === green) h = 60 * ((blue - red) / delta + 2)
    else h = 60 * ((red - green) / delta + 4)
  }
  if (h < 0) h += 360
  return { h, s: max === 0 ? 0 : delta / max, v: max }
}

