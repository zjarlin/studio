import type { Context } from '@deepseek-ai/cordis'

export type CompiletimePluginPhase = 'before-app' | 'after-app'

export type CompiletimePluginType = abstract new (...args: any[]) => CompiletimePlugin

/**
 * 编译进宿主的生命周期插件。
 *
 * 具体能力直接实现这个契约，组合根只负责从 DI `getAll()` 取出并应用，
 * 不再维护一个聚合式 host runtime 或逐项插件清单。
 */
export abstract class CompiletimePlugin {
  readonly enabled = true
  readonly phase: CompiletimePluginPhase = 'after-app'
  readonly dependsOn: readonly CompiletimePluginType[] = []

  /** JS 没有 Kotlin 的 qualifiedName；类名足够用于启动诊断，依赖匹配使用构造器身份。 */
  get id(): string {
    return this.constructor.name || '(anonymous)'
  }

  abstract apply(root: Context): void | Promise<void>
}

/** 按启用状态和依赖关系解析插件顺序；无依赖插件保持 DI getAll() 的稳定顺序。 */
export function resolveCompiletimePluginOrder<P extends CompiletimePlugin>(
  plugins: Iterable<P>,
): P[] {
  const enabled = [...plugins].filter((plugin) => plugin.enabled)
  const pluginsByType = new Map<CompiletimePluginType, P>()
  for (const plugin of enabled) {
    const type = plugin.constructor as CompiletimePluginType
    if (pluginsByType.has(type)) {
      throw new Error(`编译时插件重复注册: ${plugin.id}`)
    }
    pluginsByType.set(type, plugin)
  }

  for (const plugin of enabled) {
    const missing = plugin.dependsOn.filter((dependency) => !pluginsByType.has(dependency))
    if (missing.length > 0) {
      throw new Error(
        `编译时插件 ${plugin.id} 缺少依赖: ${missing.map((dependency) => dependency.name).join(', ')}`,
      )
    }
  }

  const state = new Map<CompiletimePluginType, 'visiting' | 'visited'>()
  const path: CompiletimePluginType[] = []
  const ordered: P[] = []

  const visit = (type: CompiletimePluginType): void => {
    const plugin = pluginsByType.get(type)
    if (!plugin) {
      throw new Error(`编译时插件依赖未注册: ${type.name}`)
    }
    const current = state.get(type)
    if (current === 'visited') return
    if (current === 'visiting') {
      const cycleStart = Math.max(path.indexOf(type), 0)
      const cycle = [...path.slice(cycleStart), type].map((item) => item.name).join(' -> ')
      throw new Error(`编译时插件存在循环依赖: ${cycle}`)
    }

    state.set(type, 'visiting')
    path.push(type)
    for (const dependency of plugin.dependsOn) {
      visit(dependency)
    }
    path.pop()
    state.set(type, 'visited')
    ordered.push(plugin)
  }

  for (const plugin of enabled) visit(plugin.constructor as CompiletimePluginType)
  return ordered
}
