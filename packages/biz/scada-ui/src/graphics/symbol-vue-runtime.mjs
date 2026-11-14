// Vue 图元可用的宿主运行时。ECharts 使用完整浏览器包，由 Vite 产出独立静态资源，
// 不写进每一条图元资产；只有实际导入 echarts 的图元才会加载它。
import echartsRuntimeUrl from './symbol-echarts-runtime.ts?worker&url'

const ECHARTS_MARKER = /\bdata-symbol-runtime\s*=\s*["']echarts["']/i

/** HTML 运行文档需要追加的可信脚本 URL；普通 Vue、HTML、SVG 图元不承担 ECharts 体积。 */
export function vueSymbolRuntimeScripts(html) {
  if (!ECHARTS_MARKER.test(String(html ?? ''))) return []
  return [new URL(echartsRuntimeUrl, document.baseURI).href]
}
