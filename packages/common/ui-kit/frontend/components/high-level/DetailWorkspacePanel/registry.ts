import { computed, defineAsyncComponent, shallowRef, type Component, type ComputedRef } from 'vue'

export interface WorkspaceOwner { modelCode: string; id: string | number }

/**
 * 详情工作台的「面板」与「工具」两套注册表。
 *
 * 面板 = 一个页签的内容（物模型、接入、采集历史……）；工具 = 页面头部的一个按钮
 * （组件库、导入导出……）。两者都由**别的功能包**在装载时注册，页面本身不认识它们。
 *
 * 为什么必须是注册表而不是 import：提供面板的包（`iot-assembly`）现在是可装卸的
 * 市场条目。静态 import 会把「装没装它」变成构建期常量，卸载后页面还在渲染它的标签页，
 * 点进去是一片空白 —— 那种失败看起来像页面坏了，其实是依赖已经撤了。
 */
const panels = new Map<string, { component: Component; props: Record<string, unknown> }>()
const tools = new Map<string, { key: string; title: string; order: number; component: Component }>()

/**
 * 注册表版本号。
 *
 * 页面按「这个 key 有没有注册」决定要不要画出那个页签：装配包装上之后标签页必须
 * 立刻出现，卸掉必须立刻消失。版本号让下面的计算属性跟着注册表变化重算，
 * 页面不需要自己监听，也不需要重新挂载。
 */
const revision = shallowRef(0)

function bump(): void {
  revision.value += 1
}

export function registerWorkspacePanel(key: string, loader: () => Promise<{ default: Component }>, props: Record<string, unknown> = {}) {
  if (panels.has(key)) throw new Error(`详情面板已注册：${key}`)
  const entry = { component: defineAsyncComponent(loader), props }
  panels.set(key, entry)
  bump()
  return () => {
    if (panels.get(key) === entry) {
      panels.delete(key)
      bump()
    }
  }
}

export const resolveWorkspacePanel = (key: string) => panels.get(key)

/**
 * 这个页签当前是否可用。
 *
 * 返回值是计算属性而不是布尔：注册表在运行期变化（市场装上/卸下提供方），
 * 读一次布尔只会在挂载那一刻对，之后就一直错。
 */
export function useWorkspacePanel(key: string): ComputedRef<boolean> {
  return computed(() => {
    // 显式读版本号：`panels` 本身不是响应式的，靠它触发重算。
    void revision.value
    return panels.has(key)
  })
}

/**
 * 工作台工具（页面头部按钮）。
 *
 * `title` 由注册方给成品文案，不在这里做 i18n key 约定：工具是页面的一部分，
 * 它的名字属于提供方；注册表只负责「有哪些工具、按什么顺序画」。
 * `component` 就是按钮本身——工具自己决定是 `el-button`、图标按钮，还是带下拉的一整块。
 */
export function registerWorkspaceTool(key: string, tool: { title: string; order?: number; loader: () => Promise<{ default: Component }> }) {
  if (tools.has(key)) throw new Error(`工作台工具已注册：${key}`)
  const entry = { key, title: tool.title, order: tool.order ?? 100, component: defineAsyncComponent(tool.loader) }
  tools.set(key, entry)
  bump()
  return () => {
    if (tools.get(key) === entry) {
      tools.delete(key)
      bump()
    }
  }
}

/** 当前已注册的工具，按 `order` 升序；注册表变化时自动重算。 */
export function useWorkspaceTools(): ComputedRef<readonly { key: string; title: string; order: number; component: Component }[]> {
  return computed(() => {
    void revision.value
    return [...tools.values()].sort((left, right) => left.order - right.order)
  })
}
