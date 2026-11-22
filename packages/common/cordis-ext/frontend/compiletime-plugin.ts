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
  /**
   * 稳定身份；市场记录、诊断输出都用它。
   *
   * 省略时等于 `name`：`name` 本来就必填，市场卡片也只认它，再抄一遍 `id` 只是重复。
   * 需要机器可读、跟显示文案解耦的键（`host/request`）时显式声明。
   *
   * 不能拿类名当默认值：生产构建会把类名压成 `vo`、`SH` 这类短名（实测），
   * 派出来的 id 既不可读也不跨构建稳定，不同 chunk 之间还可能撞成同一个短名。
   */
  readonly id?: string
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
  /**
   * 是否参与装配；`resolveCompiletimePluginOrder` 先按它过滤。
   *
   * 注解写成 `boolean` 而不是让 TS 推断：字段初始化为 `true` 时推断结果是**字面量类型**
   * `true`，任何子类再写 `override readonly enabled = <表达式>` 都会被判 TS2416
   * （`boolean` 不可赋给 `true`）。宿主里确实存在「按构建期开关决定装不装」的插件
   * （`ui/src/cordis-plugins/local-backend-plugin.ts`，实测 `vue-tsc` 报 TS2416），
   * 所以这里必须显式放宽。
   */
  readonly enabled: boolean = true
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

  /** 市场条目与启动诊断共用的身份；`id` 与 `name` 至少要有一个。 */
  abstract readonly manifest: CompiletimePluginManifest

  /**
   * 身份：优先 `manifest.id`，否则就是 `manifest.name`。
   *
   * 默认值必须来自字符串字面量。类名、`constructor.name`、`Function#toString` 在生产
   * 构建里都被压成 `vo`、`SH`（实测 `IDS ["vo","yo"]`）：派生出的 id 不可读、不跨构建
   * 稳定，不同 chunk 还可能撞成同一个短名，让启动直接报 id 冲突。
   */
  get id(): string {
    return this.manifest.id ?? this.manifest.name
  }

  /**
   * 带已解析 `id` 的清单，给市场之类需要完整身份的消费方。
   *
   * 宿主投影和夹具都取这一份：任何地方自己 `{ ...manifest, id: plugin.id }` 都会在
   * 忘记补 `id` 时静默产出一条 `id: undefined` 的市场记录，而 `id` 现在默认省略。
   */
  get resolvedManifest(): CompiletimePluginManifest & { readonly id: string } {
    return { ...this.manifest, id: this.id }
  }

  abstract apply(root: Context): void | Promise<void>
}

/**
 * 报错用：说清是哪个插件。
 *
 * 默认 id 就是 `name`，所以冲突要么是两个插件重名，要么是显式 `id` 抄了两遍；
 * 带上「名字 + 显式 id」才能一眼看出该改哪边。类名在这里帮不上忙——生产构建里它是短名。
 */
function describePlugin(plugin: CompiletimePlugin): string {
  const { name, id } = plugin.manifest
  return id === undefined ? `name=${name}` : `name=${name}（id=${id}）`
}

/** 按启用状态和依赖关系解析插件顺序；无依赖插件保持 DI getAll() 的稳定顺序。 */
export function resolveCompiletimePluginOrder<P extends CompiletimePlugin>(
  plugins: Iterable<P>,
): P[] {
  const enabled = [...plugins].filter((plugin) => plugin.enabled)
  const pluginsByType = new Map<CompiletimePluginType, P>()
  // `id` 省略时等于 `name`，所以重名和显式 id 撞车是同一个问题：
  // 市场记录和诊断输出会互相覆盖，而只报一个名字时极难查。
  const ids = new Map<string, P>()
  for (const plugin of enabled) {
    const type = plugin.constructor as CompiletimePluginType
    if (pluginsByType.has(type)) {
      throw new Error(`编译时插件重复注册: ${plugin.id}`)
    }
    pluginsByType.set(type, plugin)
    const existing = ids.get(plugin.id)
    if (existing && existing !== plugin) {
      throw new Error(
        `编译时插件 id 冲突: ${plugin.id}，来自 ${describePlugin(existing)} 和 ${describePlugin(plugin)}。` +
          '默认 id 就是 manifest.name，重名的插件请显式写 manifest.id。',
      )
    }
    ids.set(plugin.id, plugin)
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
