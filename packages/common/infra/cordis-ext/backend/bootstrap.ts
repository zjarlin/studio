import { Context, type Plugin } from '@deepseek-ai/cordis'

import {
  CompiletimePlugin,
  resolveCompiletimePluginOrder,
} from './compiletime-plugin.ts'

/**
 * 一次前端 / 后端启动的**同构那一段**。
 *
 * `ui/src/quickstart/application.ts` 与 `backend-ts/src/app/host/application.ts`
 * 做的事逐字相同：建根上下文 → 装一次 DI 桥 → 取一次 `getAll(CompiletimePlugin)`
 * → 按 `phase` + `dependsOn` 顺序 `apply()`。差别只有两处，都不属于「启动顺序」：
 *
 * | | UI | 后端 |
 * | --- | --- | --- |
 * | 桥接子类 | `InversifyUi` | `InversifyBackend` |
 * | 组合根输入 | 无 | `root.di.bindInstance(HOST_OPTIONS, options)` |
 *
 * 以前这段代码在两个宿主里各写一份，靠「谁记得同步改另一处」维持一致 ——
 * 典型的漂移是「前端调了 `shouldApply()`、后端没调」，而症状只会在某个
 * 带 `@ConditionalOnRole` 的后端插件上表现为「不该装却装了」，没有报错。
 * 现在它只有一份实现，宿主只剩「哪一半 + 输入是什么」。
 *
 * ## 为什么拆成两个函数而不是一个
 *
 * 后端必须在桥接装好、插件装载**之前**往容器里绑 `HOST_OPTIONS`，失败时又必须
 * 拿着 `root` 去回收（先取连接、再卸 fiber）。一次性函数会把 `root` 关在内部，
 * 调用方既插不进这一步、也拿不到半成品上下文。所以：
 *
 * - {@link createCompiletimeContext}：建根 + 装桥，返回 `Context`（此时 `di` 已就绪）；
 * - {@link applyCompiletimePlugins}：排序 + 复核 + 逐个 `apply()`。
 */

/** {@link createCompiletimeContext} 的参数。 */
export interface CompiletimeContextOptions {
  /**
   * 根上下文的 `baseUrl`，用于解析相对模块说明符。
   *
   * 后端传 `import.meta.url`（Bun 侧有相对路径插件说明符）；浏览器不需要，省略。
   * **不能**在包里写死：包自己的 `import.meta.url` 指向包目录，不是宿主。
   */
  readonly baseUrl?: string
}

/**
 * 建 Cordis 根并装一次 DI 桥。
 *
 * 桥接必须**最先**装：`InversifyBridgeBase` 在构造那一刻把「已经被求值的」
 * `@Single` 注册表一次性装进 Inversify 容器。之后再 import 的 provider 只是往
 * 登记表里追加，容器不会回头再读 —— 症状是「服务名都在、容器里是空的」。
 * 因此 `./di` 的副作用 import 必须在调用本函数之前完成求值（前端是
 * 宿主真实注册模块（`ui/src/host/registrations.ts`），后端是 `controllers.generated.ts` 那一串）。
 */
export async function createCompiletimeContext(
  bridge: Plugin,
  options: CompiletimeContextOptions = {},
): Promise<Context> {
  const root = new Context()
  if (options.baseUrl !== undefined) root.baseUrl = options.baseUrl
  await root.plugin(bridge)
  return root
}

/**
 * 按 `phase` + `dependsOn` 拓扑顺序装载编译期插件，返回真正 `apply` 过的清单。
 *
 * 两道剪枝各管一段，不能合并：
 *
 * 1. `resolveCompiletimePluginOrder()` 只按**构建期可知**的条件剪（档位 / 演示模式）。
 *    排序发生在登录之前，那时配置与角色都还没有；按完整条件剪会把「超管可见」的
 *    插件全部误删，且登录后再也回不来。
 * 2. `shouldApply()` 在这里补上「登录后才知道」的那一半（配置 / 会话 / 角色）。
 *    **前后端都必须走这一步**：跳过它的症状是「声明了条件却照样装」，不报错。
 *
 * 返回值是**已应用**的插件（顺序即执行顺序），给启动诊断与用例断言用；
 * 调用方不需要它时忽略即可。抛错时保持 `root` 活着 —— 回收是调用方的事
 * （后端要先从容器里取业务连接再卸 fiber，见 `startHost()`）。
 */
export async function applyCompiletimePlugins(
  root: Context,
  /**
   * 要装载的清单；省略时取容器里的 `getAll(CompiletimePlugin)`（宿主只走这一条）。
   *
   * 显式传入是给**用例与诊断**用的：`@Single` 的登记表是**进程级**的，同一个
   * `bun test` 进程里跑多组夹具会互相看见对方的探针类，其中「重名插件」那组夹具
   * 一进 `getAll` 就会让排序抛 id 冲突 —— 报错来自别的文件，与被测行为无关。
   *
   * 这个参数不能写成默认值 `root.di.getAll(...)`：默认参数在函数体之前求值，
   * 没装桥时会先抛 `TypeError`，把下面那条可诊断的错误盖掉。
   */
  plugins?: Iterable<CompiletimePlugin<any, any>>,
): Promise<readonly CompiletimePlugin<any, any>[]> {
  // 每个节点都声明 `di`：它会在自己的子 fiber 里运行，而 Cordis 只有在 Fiber 声明了
  // 服务依赖之后才允许读 `ctx.di`。没有桥时继续往下走会得到「cannot get property
  // "di" without inject」，或者更糟——纤维永远 PENDING。这里先给出可诊断的失败。
  if (root.get('di', false) === undefined) {
    throw new Error('applyCompiletimePlugins() 需要先安装 DI 桥；请先调用 createCompiletimeContext()')
  }

  const applied: CompiletimePlugin<any, any>[] = []
  for (const plugin of resolveCompiletimePluginOrder(
    plugins ?? root.di.getAll(CompiletimePlugin),
  )) {
    if (!plugin.shouldApply()) continue
    // 拓扑顺序原样保留，但每个节点变成真正的 Cordis 子 fiber：
    // - `apply` 里登记的 effect / 端口绑定归这个节点所有，可单独卸载；
    // - 根 fiber 卸载时 Cordis 按创建顺序逆序回收，依赖方先于被依赖方；
    // - `ctx.registry` 能直接看到每个节点，不再是「同一根上下文里排队调函数」。
    const fiber = root.plugin(plugin.toCordisPlugin({ inject: ['di'] }))
    await fiber
    applied.push(plugin)
  }
  return applied
}
