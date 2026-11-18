// 官方模块在同一构建图中合并，根入口与按需入口共享注册表和内部实例。
import * as echarts from 'echarts'
import * as core from 'echarts/core'
import * as components from 'echarts/components'
import * as charts from 'echarts/charts'
import * as features from 'echarts/features'
import * as renderers from 'echarts/renderers'

const modules = Object.freeze({
  echarts,
  'echarts/core': core,
  'echarts/components': components,
  'echarts/charts': charts,
  'echarts/features': features,
  'echarts/renderers': renderers
})
const target = globalThis as typeof globalThis & {
  echarts: typeof echarts
  __symbolEchartsModules: typeof modules
}
target.echarts = echarts
target.__symbolEchartsModules = modules
