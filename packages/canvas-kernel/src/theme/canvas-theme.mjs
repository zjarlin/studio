// 画布主题：深色 / 白天两套取色，以及宿主主题（html 上的 dark / light 类）的识别。
//
// Leafer 画布上的底色、网格与图元是画上去的，读不到 CSS 变量，所以画布这份取值是独立数据源；
// 主题只由 html 上的类决定，不新增第二套开关。

export const CANVAS_THEMES = ['dark', 'light']

/** 未识别值一律回落深色，避免宿主写错主题名导致画布没有颜色。 */
export function normalizeCanvasTheme(value, fallback = 'dark') {
  return CANVAS_THEMES.includes(value) ? value : fallback
}

const SYMBOL_SURFACES = {
  dark: { body: '#172b3c', outline: '#b8d2e4', muted: '#526b7e', warm: '#fbbf24' },
  light: { body: '#e2e8f0', outline: '#334155', muted: '#94a3b8', warm: '#b45309' }
}

const SYMBOL_ACCENTS = {
  dark: { idle: '#38bdf8', running: '#34d399', alarm: '#fb7185', offline: '#718096' },
  light: { idle: '#0284c7', running: '#047857', alarm: '#e11d48', offline: '#64748b' }
}

// 画布底色、40px 网格、图元标签、量程刻度槽：与图元取色分开，切主题时一起换。
const CANVAS_CHROME = {
  dark: {
    canvasBg: '#0f1b28',
    grid: '#ffffff08',
    label: '#d8e7f0',
    track: '#ffffff18',
    accent: '#38bdf8',
    highlight: '#f59e0b',
    scrim: '#020b16b3'
  },
  light: {
    canvasBg: '#ffffff',
    grid: '#0f1b280f',
    label: '#1f2a37',
    track: '#0f1b2818',
    accent: '#0284c7',
    highlight: '#d97706',
    scrim: '#0f1b2859'
  }
}

/** 画布自身的取色；返回值是副本，调用方改它不会污染主题表。 */
export function canvasPalette(theme = 'dark') {
  return { ...CANVAS_CHROME[normalizeCanvasTheme(theme)] }
}

/**
 * 图元取色：状态决定强调色，主题决定表面与强调色的具体值。
 *
 * 第二个参数缺省为深色，因此既有调用（含 SVG 导出）保持原有输出不变。
 */
export function symbolPalette(state = 'idle', theme = 'dark') {
  const key = normalizeCanvasTheme(theme)
  const accent = SYMBOL_ACCENTS[key][state]
  if (!accent) {
    throw new Error('Unknown symbol state: ' + state)
  }
  const surface = SYMBOL_SURFACES[key]
  return {
    none: 'none',
    body: surface.body,
    outline: surface.outline,
    muted: surface.muted,
    accent,
    accentDim: accent + '40',
    warm: surface.warm
  }
}

/**
 * 宿主主题识别：优先读 `data-theme`，再读 `light` / `dark` 类。
 *
 * DICS 用 `data-theme`（`:root[data-theme='light']`），IoT 等宿主用 `html.light` /
 * `html.dark`。两套信号都只是宿主主题的入口，画布取值仍只来自本模块，避免
 * 每个消费方各写一份主题判断。
 */
export function detectCanvasTheme(root) {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement)
  if (!element) {
    return 'dark'
  }
  const declared = element.dataset?.theme
  if (declared === 'light' || declared === 'dark') {
    return declared
  }
  if (element.classList?.contains('light')) {
    return 'light'
  }
  if (element.classList?.contains('dark')) {
    return 'dark'
  }
  return 'dark'
}

/** 监听宿主主题变化；返回取消订阅函数，环境不支持时返回空函数。 */
export function watchCanvasTheme(listener, root) {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement)
  if (!element || typeof MutationObserver === 'undefined') {
    return () => {}
  }
  let current = detectCanvasTheme(element)
  const observer = new MutationObserver(() => {
    const next = detectCanvasTheme(element)
    if (next === current) {
      return
    }
    current = next
    listener(next, current)
  })
  observer.observe(element, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  return () => observer.disconnect()
}
