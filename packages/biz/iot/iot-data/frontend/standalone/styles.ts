import pageCss from './page.css?inline'

const PAGE_STYLE_ID = 'zjarlin-iot-data-page-styles'

/**
 * 本页完整 CSS 文本（已内联进 `dist/standalone.js`，这里再导出一次是为了两种情况）：
 *
 * - 严格 CSP（`style-src` 不含 `'unsafe-inline'`）的项目：`styles: false` 关掉自动注入，
 *   自己把这段文本放进 nonce 的 `<style>`；
 * - 想用构建工具处理这份 CSS（PostCSS / Tailwind `@layer`）的项目：
 *   也可以用包的 `@zjarlin/iot-data-ui/style.css`。
 */
export const IOT_DATA_PAGE_CSS: string = pageCss
export const IOT_DATA_PAGE_STYLE_ID = PAGE_STYLE_ID

/**
 * 按 id 判重，而不是只靠模块内布尔量。
 *
 * 同一页可能被两个入口各注入一次（消费方先 `register()` 再 `render()`），模块也未必
 * 只有一份实例（微前端 / 双份依赖）。文档里已经有这个 `<style>` 就跳过。
 */
function appendStyleOnce(id: string, css: string): void {
  if (document.getElementById(id)) return
  const style = document.createElement('style')
  style.id = id
  style.textContent = css
  document.head.appendChild(style)
}

/**
 * 注入本页样式。**只注入自己的**，不含任何 UI 框架的 CSS。
 *
 * 页面不依赖 UI 框架：样式用语义化 HTML + 自己的 CSS，只把 Element Plus 的
 * `--el-*` 变量当**可选**主题输入（有就跟随，没有就用回退值）。所以：
 * - 任意 Vue 项目（Ant Design Vue / Naive UI / 纯手写）都能直接用它；
 * - 宿主里 Element Plus 主题生效时，颜色和圆角自动跟随，不需要额外配置。
 *
 * 幂等：按 `<style id>` 判重。`options` 保留是为了兼容旧调用方（旧签名里的
 * `elementPlus` 已无效：UI 框架不再参与样式）。
 */
export function injectIotDataStyles(
  options: { id?: string } & Record<string, unknown> = {}
): void {
  if (typeof document === 'undefined') return
  appendStyleOnce(options.id ?? PAGE_STYLE_ID, pageCss)
}
