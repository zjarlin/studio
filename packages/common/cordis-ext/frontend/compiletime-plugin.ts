import type { Context } from '@deepseek-ai/cordis'

const phases = ['provide', 'before-app', 'after-app'] as const
export type CompiletimePluginPhase = typeof phases[number]

export type CompiletimePluginType = abstract new (...args: any[]) => CompiletimePlugin

/**
 * 编译期插件的市场描述。
 *
 * 插件在继承 `CompiletimePlugin` 时就写清楚自己是谁；市场只读 `getAll(CompiletimePlugin)`
 * 渲染这些字段，不再单独维护一份 `id/name/description` 清单。
 * `category` 用字符串而不是联合类型：市场包拥有分类词表，生命周期契约不反向依赖它。
 */
export interface CompiletimePluginManifest {
  /** 稳定身份，跨构建不变；市场记录、诊断输出都用它。 */
  readonly id: string
  readonly name: string
  readonly description: string
  readonly category?: string
  readonly publisher?: string
  readonly version?: string
  /** 内置插件由宿主生命周期管理，用户不能在市场里装卸。 */
  readonly builtIn?: boolean
}

/**
 * 编译进宿主的生命周期插件。
 *
 * 具体能力直接实现这个契约，组合根只负责从 DI `getAll()` 取出并应用，
 * 不再维护一个聚合式 host runtime 或逐项插件清单。
 */
export abstract class CompiletimePlugin {
  readonly enabled = true
  readonly phase: CompiletimePluginPhase = 'after-app'
  /**
   * 依赖的其它编译期插件。
   *
   * 保持实例字段（不是 getter）：子类用 `override readonly dependsOn = [...]` 覆盖时
   * 由 TypeScript 的 TS2610 校验「基类是字段、子类也是字段」；若基类写成 getter，
   * 每个子类的字段覆盖都会被判为不兼容。写成 getter 的基类还会把子类原型上的
   * `get dependsOn()` 静默遮蔽成空数组（实测），循环依赖因此检测不到。
   */
  readonly dependsOn: readonly CompiletimePluginType[] = []

  /** 市场条目与启动诊断共用的身份；子类必须声明，不要靠类名或定义文件序号。 */
  abstract readonly manifest: CompiletimePluginManifest

  get id(): string {
    return this.manifest.id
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
      if (phases.indexOf(pluginsByType.get(dependency)!.phase) > phases.indexOf(plugin.phase)) {
        throw new Error(`编译时插件 ${plugin.id} 不能依赖后续阶段的 ${dependency.name}`)
      }
      visit(dependency)
    }
    path.pop()
    state.set(type, 'visited')
    ordered.push(plugin)
  }

  for (const phase of phases) {
    for (const plugin of enabled) {
      if (plugin.phase === phase) visit(plugin.constructor as CompiletimePluginType)
    }
  }
  return ordered
}
