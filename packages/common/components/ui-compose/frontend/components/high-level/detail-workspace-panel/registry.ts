import { computed, defineAsyncComponent, type Component, type ComputedRef } from 'vue'
import { Contribution } from '@zjarlin/cordis-ext/frontend'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'

/**
 * 详情工作台的「面板」与「工具」两套贡献点。
 *
 * 面板 = 一个页签的内容（物模型、接入、采集历史……）；工具 = 页面头部的一个按钮
 * （组件库、导入导出……）。两者都由**别的功能包**在装载时贡献，页面本身不认识它们：
 * 提供面板的包（`iot-assembly`）是可装卸的市场条目，静态 import 会把「装没装它」变成
 * 构建期常量 —— 卸载后页面还在渲染它的标签页，点进去是一片空白，看起来像页面坏了。
 *
 * ## 为什么是 token，而不是又一张注册表
 *
 * 这里以前是模块级 `Map` + `revision` 版本号 + 自己的「注册 / 查询 / 通知」协议：
 * 容器里明明已经有 `getAll`，却为每套贡献点又发明一遍，装卸语义还得各自维护
 * （面板一套、工具一套，布局包当年还有第三套）。
 *
 * 现在只有容器一张表，与 `@zjarlin/layout` 的扩展点完全同构：
 *
 * | 环节 | 实现 |
 * | --- | --- |
 * | 声明 | 本文件的抽象类（`WorkspacePanelContribution` / `WorkspaceToolContribution`） |
 * | 注册 | `ctx.di.contribute(Token, value)`（插件 Fiber 内）或 `@Single(Token)`（模块求值期） |
 * | 消费 | `useAll(Token)`（已按 `order` 升序、引用稳定、随绑定变化重算） |
 *
 * 「这个页签在不在」于是回到它本来的含义：容器里有没有这条绑定。装上有、卸掉没，
 * 中间不需要任何手工 `bump()`。
 *
 * 文件名沿用 `registry`：这是包的内部路径，跨包调用点已经写过很多处，
 * 改名只换来一次无收益的连锁修改。
 */

export interface WorkspaceOwner {
  modelCode: string
  id: string | number
}

/**
 * 「按需加载一个组件」的贡献点公共形状。
 *
 * `component` 写成 getter 而不是字段：字段初始化在子类字段**之前**执行，
 * `readonly component = defineAsyncComponent(this.loader)` 读到的是 `undefined`。
 * getter 在首次渲染时才求值并顺手缓存 —— `defineAsyncComponent` 每调用一次都会造出
 * 一个新的包装组件，不缓存的话同一个页签每次渲染都会重挂。
 */
abstract class LazilyLoadedContribution extends Contribution {
  abstract readonly loader: () => Promise<{ default: Component }>

  private asyncComponent?: Component

  get component(): Component {
    return (this.asyncComponent ??= defineAsyncComponent(this.loader))
  }
}

/**
 * 详情工作台的一个页签。
 *
 * `props` 原样透传给面板组件（装配包用它传 `section`）；`owner` / `record` / `refresh`
 * 由工作台每次渲染时传入，不属于贡献点。
 */
export abstract class WorkspacePanelContribution extends LazilyLoadedContribution {
  readonly props: Record<string, unknown> = {}
}

/** 工作台头部的一个工具按钮。`id` 就是原来的注册键。 */
export abstract class WorkspaceToolContribution extends LazilyLoadedContribution {
  /**
   * 按钮文案由贡献方给成品，不在这里做 i18n key 约定：工具是页面的一部分，它的名字
   * 属于提供方；贡献点只负责「有哪些工具、按什么顺序画」。
   */
  abstract readonly title: string
}

/** 当前所有面板，已按 `order` 升序；随容器绑定变化重算。 */
export function useWorkspacePanels(): ComputedRef<readonly WorkspacePanelContribution[]> {
  return useAll(WorkspacePanelContribution)
}

/**
 * 这个页签的贡献点（未装载时为 `undefined`）。
 *
 * 返回计算属性而不是查一次表：容器里的绑定会在运行期变化（市场装上/卸下提供方），
 * 挂载那一刻查到的答案之后就不成立了。
 */
export function useWorkspacePanelEntry(key: string): ComputedRef<WorkspacePanelContribution | undefined> {
  const panels = useWorkspacePanels()
  return computed(() => panels.value.find((panel) => panel.id === key))
}

/**
 * 这个页签当前是否可用。
 *
 * 消费方**不要**写 `const panels = { models: useWorkspacePanel('…') }` 再
 * `v-if="panels.models"`：`<script setup>` 只解包顶层 ref，对象里的 ref 恒为真，
 * 页签就再也去不掉（真实缺陷：装配包卸掉后七个页签仍在，点进去全空）。
 */
export function useWorkspacePanel(key: string): ComputedRef<boolean> {
  const panel = useWorkspacePanelEntry(key)
  return computed(() => panel.value !== undefined)
}

/** 当前所有工具，已按 `order` 升序；随容器绑定变化重算。 */
export function useWorkspaceTools(): ComputedRef<readonly WorkspaceToolContribution[]> {
  return useAll(WorkspaceToolContribution)
}
