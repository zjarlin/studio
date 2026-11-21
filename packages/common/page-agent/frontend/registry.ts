import { inject, onActivated, onDeactivated, onMounted, onScopeDispose, provide, shallowRef, watch, type InjectionKey } from 'vue'
import { createRegistry } from './runtime.mjs'

export type JSONSchema = Record<string, unknown>
export interface PageAgentTool {
  name: string
  description: string
  parameters: JSONSchema
  execute: (args: unknown, signal: AbortSignal) => unknown | Promise<unknown>
}
export interface PageAgentOptions {
  id: () => string
  prompt: () => string
  getContext: () => unknown
  tools: PageAgentTool[]
}
function makeRegistry() {
  const revision = shallowRef(0)
  const registry = createRegistry(() => revision.value++)
  return { revision, registry }
}
const key: InjectionKey<ReturnType<typeof makeRegistry>> = Symbol('page-agent')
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

export function providePageAgent() {
  const value = makeRegistry()
  provide(key, value)
  return value
}
export function injectPageAgent() {
  const value = inject(key)
  if (!value) throw new Error('PageAgent requires providePageAgent() in an ancestor setup')
  return value
}
export function usePageAgent(options: PageAgentOptions) {
  const value = inject(key, undefined)
  if (!value) return
  const { registry } = value
  let dispose: (() => void) | undefined
  let active = false
  const unregister = () => { dispose?.(); dispose = undefined }
  const register = () => {
    if (dispose) return
    active = true
    dispose = registry.register(options)
  }
  onMounted(register)
  onActivated(register)
  onDeactivated(() => { active = false; unregister() })
  onScopeDispose(() => { active = false; unregister() })
  watch(options.id, () => { if (active) { unregister(); register() } }, { flush: 'sync' })
}
