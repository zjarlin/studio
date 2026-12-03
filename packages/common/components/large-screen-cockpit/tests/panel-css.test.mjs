// 面板的 CSS 契约：**渲染器的尺寸由渲染器自己说**，面板不替它决定主轴尺寸。
//
// 真实事故（2026-12-02，浏览器实测）：把组态画布发布成页面后，用 `?mode=run` 打开，
// 外壳确实摘掉了、`.published-page.is-runtime` 也确实写着 `height: 100dvh`，
// 但整块只剩 390px 高（视口 1080），下半屏是空白。原因不在页面，在本面板：
// 渲染器是面板的 flex 子项，而面板给它的是 `flex: 1`（`flex-basis: 0%`）。
// flex 主轴尺寸优先看 `flex-basis`，与子元素自己的 `height` 无关 —— 于是 `100dvh`
// 被静默忽略。类型检查、构建、单测、`#/home` 的首屏验收全都是绿的：
// 首屏走的是「填满内容区」那条路，只有独立运行态需要子元素自己声明视口高度。
//
// 判据（机械可查）：`.cockpit-panel-canvas` 的 `flex-basis` 不许是 0 / 0%。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const panel = readFileSync(
  new URL('../frontend/components/cockpit-panel/CockpitPanel.vue', import.meta.url),
  'utf8'
)

/** 取 `<style>` 里某个选择器的声明体（按第一个 `{` 到匹配的 `}`）。 */
function declarations(selector) {
  const start = panel.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `面板样式里没有 ${selector}`)
  const body = panel.slice(panel.indexOf('{', start) + 1, panel.indexOf('}', start))
  return body
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .map((line) => line.trim())
    .filter(Boolean)
}

test('渲染器容器不许用 flex-basis: 0%，否则渲染器自己的 height 会被静默忽略', () => {
  const decls = declarations('.cockpit-panel-canvas')
  const flex = decls.find((line) => line.startsWith('flex:'))
  assert.ok(flex, '.cockpit-panel-canvas 应当显式声明 flex')
  // `flex: 1` 的简写等价于 `1 1 0%`，同样会盖掉子元素的 height —— 两种写法都不许。
  const shorthand = flex.slice('flex:'.length).trim()
  assert.ok(
    !/^(1|auto)?\s*1\s*0(\.0+)?%?$/.test(shorthand) && !/^0(\.0+)?%?$/.test(shorthand),
    `flex-basis 不能是 0：${flex}`
  )
  assert.match(shorthand, /\bauto\b/, `flex-basis 应当显式写 auto：${flex}`)
  // 收缩能力要保留：否则渲染器会把面板顶出容器。
  assert.ok(
    decls.some((line) => line.replace(/\s+/g, '') === 'min-height:0'),
    'min-height: 0 必须保留，否则渲染器不能收缩进面板'
  )
})

test('`bare` 的 100% 高度保持：首屏「整页一张大屏」依赖它吃满内容区', () => {
  // 这一条与上面那条是一对：`bare` 用 `height: 100%`（面板有确定高度时生效），
  // 独立运行态用渲染器自己的 `100dvh`（面板没有确定高度时也能生效）。
  // 两个用法共用同一个容器，所以容器既不能挡住 `100%`，也不能挡住 `height`。
  const decls = declarations('.cockpit-panel.is-bare')
  assert.ok(
    decls.some((line) => line.replace(/\s+/g, '') === 'height:100%'),
    '`bare` 面板应当 height: 100%'
  )
})
