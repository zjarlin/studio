export const SOURCE_RUNTIME_DEPENDENCIES: Readonly<Record<string, 'vue' | 'echarts'>>
export function resolveSourceRuntime(specifier: string): { id: string; dependency: 'vue' | 'echarts' } | null
