import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { ComputedRef } from 'vue'

/** 与 `@zjarlin/plugin-sdk/frontend` 的 `PageAgentTool` / `PageAgentOptions` 同形，二进制插件通过 `std:page-agent` 使用同一份契约。 */
export interface PageAgentTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute: (args: unknown, signal: AbortSignal) => unknown | Promise<unknown>
}

export interface PageAgentOptions {
  id: () => string
  prompt: () => string
  getContext: () => unknown
  /** 当前资源的独立会话键；变化时取消在途请求并切换对话历史。 */
  sessionKey?: () => string
  /** 可在提交时按当前模式裁剪，空数组表示当前页面没有工具。 */
  tools: PageAgentTool[] | (() => PageAgentTool[])
  /** 页面专属示例提示词；面板里的 ✦ 按钮据此列出样例并回填输入框。 */
  suggestions?: string[] | (() => string[])
  enabled?: () => boolean
  /** 弹窗内的挂载点，让全局对话框处于同一个焦点域。 */
  panelTarget?: () => HTMLElement | null
  /** 页面需要宿主内置的高斯溅射查看/生成工具；未声明的页面不暴露这两个工具。 */
  splat?: boolean
}

/** 通用组件只依赖注册能力，注册栈、对话与模型配置仍由助手插件持有。 */
export const HOST_PAGE_AGENT: Token<{
  usePageAgent: (options: PageAgentOptions) => ComputedRef<(() => void) | undefined>
}> = Symbol.for('zjarlin.page-agent.registry')
