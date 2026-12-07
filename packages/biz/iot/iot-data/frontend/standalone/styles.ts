import elementPlusDarkCss from 'element-plus/theme-chalk/dark/css-vars.css?inline'
import elementPlusCss from 'element-plus/dist/index.css?inline'
import pageCss from './page.css?inline'

const PAGE_STYLE_ID = 'zjarlin-iot-data-page-styles'
const ELEMENT_PLUS_STYLE_ID = 'zjarlin-iot-data-element-plus-styles'

/**
 * 按 id 判重，而不是只靠模块内布尔量。
 *
 * 同一个页面可能被两个入口各注入一次（例如消费方先 `register()` 再 `render()`），
 * 模块也未必只有一份实例（微前端 / 双份依赖）。`<style>` 已经在文档里就跳过。
 */
function appendStyleOnce(id: string, css: string): void {
  if (document.getElementById(id)) return
  const style = document.createElement('style')
  style.id = id
  style.textContent = css
  document.head.appendChild(style)
}

/**
 * 独立形态自带样式，保证「一行 render」与「一行注册路由」都不只是裸 HTML。
 *
 * 必须在**组件 setup** 里调用：只注册路由时页面是由消费方的 app 渲染的，
 * 那时 `runtime.render()` 根本没执行过 —— 样式一旦只挂在 render 上，
 * 路由形态就是一张没有内边距、没有表格线的白板。
 *
 * `elementPlus: false` 用于消费方已经装过 Element Plus 的场景 —— 此时只注入本页样式，
 * 不重复塞 300KB 的 Element Plus CSS。宿主页面走正常 CSS import，不调用本函数。
 */
export function injectIotDataStyles(options: { elementPlus?: boolean } = {}): void {
  if (typeof document === 'undefined') return
  appendStyleOnce(PAGE_STYLE_ID, pageCss)
  if (options.elementPlus !== false) {
    appendStyleOnce(ELEMENT_PLUS_STYLE_ID, `${elementPlusCss}\n${elementPlusDarkCss}`)
  }
}
