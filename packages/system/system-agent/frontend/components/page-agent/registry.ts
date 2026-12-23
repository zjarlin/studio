import { bindScopedService, useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { Token } from '@zjarlin/cordis-ext/resolver'
import { computed, onActivated, onDeactivated, onMounted, onScopeDispose, shallowRef, watch, type ComputedRef, type ShallowRef } from 'vue'
import { HOST_PAGE_AGENT, type PageAgentOptions } from '@zjarlin/ui-ports/shared/page-agent.ts'
import { createRegistry } from './runtime.mjs'

export type JSONSchema = Record<string, unknown>
export type { PageAgentOptions, PageAgentTool } from '@zjarlin/ui-ports/shared/page-agent.ts'
/**
 * 页面助手注册表：激活栈 + 一个随注册变化的版本号（面板据此重算工具与提示词）。
 *
 * 它同时是**容器里的单值端口**：`createPageAgentRegistry()` 产出的实例由
 * `system-agent` 的布局插件 `ctx.di.bindInstance` 绑进唯一容器，于是
 * - 页面里的 `usePageAgent`（可能在深层的 RouterView / KeepAlive 子树）按容器读，
 *   形状与 `@zjarlin/ui-ports/host/*` 那批端口一致，不需要「祖先组件恰好是壳」这一隐式前提；
 * - 无 Cordis 的夹具 / 探针仍可用 `providePageAgent()` 在局部作用域覆盖（同一 token）。
 *
 * 绑定在容器而不是「壳组件的作用域」是有意的：壳属于 common，不能反向依赖 system，
 * 所以壳不该知道页面助手的存在 —— 页面助手由 system-agent 自己装进容器，
 * 壳只负责提供它注册顶栏图标的位置。
 */
/** 页面助手注册表：激活栈、版本号、打开面板的入口与页面注册函数。 */
export interface PageAgentRegistry {
  revision: ShallowRef<number>
  registry: { current(): PageAgentOptions | undefined; register(value: PageAgentOptions): () => void }
  openPanel: ShallowRef<(() => void) | undefined>
  usePageAgent(options: PageAgentOptions): ComputedRef<(() => void) | undefined>
}

/** 暴露给插件 Cordis 服务的页面助手能力；接入 `std:page-agent` 时使用。 */
export interface PageAgentService {
  register(options: PageAgentOptions): () => void
  /** 打开宿主已挂载的页面助手面板；宿主没挂顶栏入口时静默无操作。 */
  open(): void
  registry: PageAgentRegistry
}

export function createPageAgentService(registry: PageAgentRegistry = createPageAgentRegistry()): PageAgentService {
  return {
    register: (options: PageAgentOptions) => registry.registry.register(options),
    open: () => registry.openPanel.value?.(),
    // Cordis 宿主已经持有服务实例时，Vue 侧必须绑定同一个注册表，不能另建一份。
    registry,
  }
}

export function createPageAgentRegistry(): PageAgentRegistry {
  const revision = shallowRef(0)
  const registry = createRegistry(() => revision.value++)
  const openPanel = shallowRef<() => void>()
  function usePageAgent(options: PageAgentOptions) {
    registerTarget(registry, options)
    return computed(() => {
      void revision.value
      return registry.current()?.id === options.id ? openPanel.value : undefined
    })
  }
  return { revision, registry, openPanel, usePageAgent }
}
/**
 * 注册表的容器 token。导出是给 `./layout-plugin` 用的：它要把实例 `bindInstance` 进
 * 唯一容器，而页面里的 `usePageAgent` 读的是同一个 token —— 两边必须是同一个符号。
 * 用 `Symbol.for` 而不是 `Symbol()`：同一个包被两个 program 各加载一次（宿主 + 预览）时，
 * 两份模块实例也得落到同一个键上。
 */
export const PAGE_AGENT_REGISTRY: Token<PageAgentRegistry> =
  HOST_PAGE_AGENT as symbol
const key = PAGE_AGENT_REGISTRY
/**
 * deep-chat 的连接回调信号：面板只用到「开流 / 关流 / 回填 / 停止」四个钩子。
 * 形状由 deep-chat 的 `connect.handler` 决定，单独放这里供页面与后续自定义渠道复用。
 */
export interface ChatSignals {
  onOpen: () => void
  onClose: () => void
  onResponse: (response: { text?: string; error?: string }) => Promise<void>
  stopClicked: { listener: () => void }
}

export function providePageAgent(existing?: PageAgentRegistry) {
  const value = existing ?? createPageAgentRegistry()
  bindScopedService(key, value)
  return value
}
/**
 * 面板取注册表：**不要求存在祖先 provider**。
 *
 * 注册表由 `system-agent` 的布局插件 `bindInstance` 进唯一容器，所以这里走「可选」取法：
 * - 已安装本包的宿主：容器里有，直接命中；
 * - 夹具 / 探针用 `providePageAgent()` 覆盖了当前作用域：作用域优先，同样命中；
 * - 两者都没有（宿主只装了包却没装布局插件）：面板返回一个空注册表，
 *   打开后是一个可聊天但没有页面工具的助手，而不是在挂载时抛错白屏。
 */
export function injectPageAgent() {
  return useService(key, { optional: true }) ?? createPageAgentRegistry()
}
export function usePageAgent(options: PageAgentOptions) {
  const value = useService(key, { optional: true })
  return value?.usePageAgent(options)
}

function registerTarget(registry: PageAgentRegistry['registry'], options: PageAgentOptions) {
  let dispose: (() => void) | undefined
  let active = false
  const unregister = () => { dispose?.(); dispose = undefined }
  const register = () => {
    active = true
    if (dispose || options.enabled?.() === false) {
      return
    }
    dispose = registry.register(options)
  }
  onMounted(register)
  onActivated(register)
  onDeactivated(() => { active = false; unregister() })
  onScopeDispose(() => { active = false; unregister() })
  watch([options.id, () => options.enabled?.() ?? true], () => {
    if (active) {
      unregister()
      register()
    }
  }, { flush: 'sync' })
}
