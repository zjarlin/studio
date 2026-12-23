import type { SymbolChart } from '../catalog/catalog.mjs'

export interface ChartEchartsRenderOptions {
  width?: number
  height?: number
  state?: string
  theme?: 'dark' | 'light'
}

/** 图表声明 + 运行数据 → ECharts option（普通对象，不依赖 echarts 运行时）。 */
export function chartEchartsOption(
  spec: SymbolChart | undefined,
  data?: unknown,
  options?: ChartEchartsRenderOptions
): Record<string, unknown>
