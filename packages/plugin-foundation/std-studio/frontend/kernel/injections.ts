/** 插件静态 `inject` 声明的服务名；Cordis 同时接受数组与 name→config 映射。 */
export function declaredInjections(plugin: unknown): string[] {
  const inject = (plugin as { inject?: unknown } | null | undefined)?.inject
  if (Array.isArray(inject)) return inject.filter((name): name is string => typeof name === 'string')
  if (inject && typeof inject === 'object') return Object.keys(inject)
  return []
}

/**
 * 声明了却没人提供的服务。
 *
 * Cordis 对缺失的必选依赖**不抛错**，只把 Fiber 停在 pending：插件显示「运行中」，
 * `apply()` 却从未执行，页面也就不存在。这里把这种静默状态变成可见的加载错误。
 */
export function missingInjections(declared: readonly string[], has: (name: string) => boolean): string[] {
  return declared.filter((name) => !has(name))
}
