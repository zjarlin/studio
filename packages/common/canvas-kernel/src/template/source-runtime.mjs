// 宿主可信运行时只允许明确入口；子路径仍共享根依赖声明。
export const SOURCE_RUNTIME_DEPENDENCIES = Object.freeze({
  vue: 'vue',
  echarts: 'echarts',
  'echarts/core': 'echarts',
  'echarts/components': 'echarts',
  'echarts/charts': 'echarts',
  'echarts/features': 'echarts',
  'echarts/renderers': 'echarts'
})

export function resolveSourceRuntime(specifier) {
  if (!Object.hasOwn(SOURCE_RUNTIME_DEPENDENCIES, specifier)) return null
  return { id: specifier, dependency: SOURCE_RUNTIME_DEPENDENCIES[specifier] }
}
