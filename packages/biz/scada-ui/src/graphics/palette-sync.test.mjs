import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  canvasPalette,
  symbolPalette,
  normalizeCanvasTheme,
  detectCanvasTheme
} from '../../../../common/canvas-kernel/src/theme/canvas-theme.mjs'

// 画布由 Leafer 绘制，取色在 JS 里；DOM 由 CSS 令牌取色。两者是同一套皮肤的两半，
// 这个测试把它们逐值钉住：任何一边改了值而另一边没跟上，都会在这里失败。

const here = dirname(fileURLToPath(import.meta.url))
const css = readFileSync(join(here, 'scada-theme.css'), 'utf8')

/** 取一个顶层规则块（`:root` 或 `.light`）里的自定义属性。 */
function tokensOf(selector) {
  const start = css.indexOf(selector + ' {')
  assert.notEqual(start, -1, `找不到主题块 ${selector}`)
  const end = css.indexOf('}', start)
  const block = css.slice(start, end)
  const tokens = new Map()
  for (const line of block.split('\n')) {
    const matched = /^\s*(--scada-[a-z0-9-]+):\s*([^;]+);/.exec(line)
    if (matched) {
      tokens.set(matched[1], matched[2].trim())
    }
  }
  return tokens
}

const dark = tokensOf(':root')
const light = tokensOf('.light')

test('深色与白天两套令牌必须一一对应', () => {
  assert.ok(dark.size > 40, '深色令牌数量异常：' + dark.size)
  const missingInLight = [...dark.keys()].filter((key) => !light.has(key))
  const missingInDark = [...light.keys()].filter((key) => !dark.has(key))
  assert.deepEqual(missingInLight, [], '白天皮肤缺少这些令牌')
  assert.deepEqual(missingInDark, [], '深色基线缺少这些令牌')
})

test('两套令牌不留相同值（切主题必须真的换色）', () => {
  const identical = [...dark.entries()]
    .filter(([key, value]) => light.get(key) === value)
    .map(([key]) => key)
  assert.deepEqual(identical, [], '这些令牌在两种主题下取值相同')
})

/** JS 主题表 → CSS 令牌的对应关系；只有这里列出的项才算被钉住。 */
const CANVAS_TOKEN_MAP = {
  dark: {
    canvasBg: '--scada-canvas',
    pageBorder: '--scada-canvas-border',
    grid: '--scada-grid',
    label: '--scada-canvas-label',
    track: '--scada-track',
    accent: '--scada-accent',
    highlight: '--scada-highlight',
    scrim: '--scada-scrim'
  }
}
CANVAS_TOKEN_MAP.light = CANVAS_TOKEN_MAP.dark

const SYMBOL_TOKEN_MAP = {
  dark: {
    body: '--scada-symbol-body',
    outline: '--scada-symbol-outline',
    muted: '--scada-symbol-muted',
    warm: '--scada-warn',
    idle: '--scada-accent',
    running: '--scada-ok',
    alarm: '--scada-widget-alarm',
    offline: '--scada-symbol-offline'
  }
}
SYMBOL_TOKEN_MAP.light = SYMBOL_TOKEN_MAP.dark

test('画布取色与 CSS 令牌一致', () => {
  for (const theme of ['dark', 'light']) {
    const palette = canvasPalette(theme)
    const tokens = theme === 'dark' ? dark : light
    for (const [key, token] of Object.entries(CANVAS_TOKEN_MAP[theme])) {
      assert.equal(palette[key], tokens.get(token), `${theme}.${key} 与 ${token} 不一致`)
    }
  }
})

test('图元取色与 CSS 令牌一致', () => {
  for (const theme of ['dark', 'light']) {
    const tokens = theme === 'dark' ? dark : light
    const idle = symbolPalette('idle', theme)
    const map = SYMBOL_TOKEN_MAP[theme]
    for (const key of ['body', 'outline', 'muted', 'warm']) {
      assert.equal(idle[key], tokens.get(map[key]), `${theme}.${key} 与 ${map[key]} 不一致`)
    }
    for (const state of ['idle', 'running', 'alarm', 'offline']) {
      assert.equal(
        symbolPalette(state, theme).accent,
        tokens.get(map[state]),
        `${theme}.${state} 强调色与 ${map[state]} 不一致`
      )
    }
  }
})

test('组件引用的 --scada-* 令牌都必须在主题文件里定义（防拼写漂移）', () => {
  const roots = [here, join(here, '../plugins/page-widgets')]
  const usages = new Map()
  for (const root of roots) {
    for (const name of readdirSync(root)) {
      if (!/\.(css|vue)$/.test(name)) {
        continue
      }
      const text = readFileSync(join(root, name), 'utf8')
      for (const matched of text.matchAll(/var\((--scada-[a-z0-9-]+)/g)) {
        if (!usages.has(matched[1])) {
          usages.set(matched[1], name)
        }
      }
    }
  }
  assert.ok(usages.size > 30, '令牌引用数量异常：' + usages.size)
  const undefinedTokens = [...usages.entries()]
    .filter(([token]) => !dark.has(token))
    .map(([token, file]) => token + ' (引用自 ' + file + ')')
  assert.deepEqual(undefinedTokens, [], '这些令牌未被定义')
})

test('未识别主题回落深色', () => {
  assert.equal(normalizeCanvasTheme('sunset'), 'dark')
  assert.equal(normalizeCanvasTheme(undefined), 'dark')
  assert.equal(normalizeCanvasTheme('light'), 'light')
  assert.deepEqual(canvasPalette('sunset'), canvasPalette('dark'))
})

test('主题识别只认 html 上的 light / dark 类', () => {
  const root = (classes) => ({ classList: { contains: (value) => classes.includes(value) } })
  assert.equal(detectCanvasTheme(root(['light'])), 'light')
  assert.equal(detectCanvasTheme(root(['dark'])), 'dark')
  assert.equal(detectCanvasTheme(root([])), 'dark')
  assert.equal(detectCanvasTheme(root(['light', 'dark'])), 'light')
  assert.equal(detectCanvasTheme(undefined), 'dark')
})

test('既有调用（只给状态）保持深色输出', () => {
  assert.equal(symbolPalette('alarm').accent, '#fb7185')
  assert.equal(symbolPalette().body, '#172b3c')
})
