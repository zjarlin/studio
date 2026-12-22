import type { PageAgentOptions, PageAgentService } from '@zjarlin/plugin-sdk/frontend'

/**
 * 宿主当前版本的页面助手允许按提交时裁剪工具、按当前资源切换会话；已发布的 SDK
 * 类型仍把 tools 描述成静态数组，所以插件在本地补这层函数形态，运行期形状与
 * `@zjarlin/system-agent-ui/components/page-agent` 的 `PageAgentOptions` 一致。
 */
export type LowCodePageAgentOptions = Omit<PageAgentOptions, 'tools'> & {
  sessionKey?: () => string
  tools: PageAgentOptions['tools'] | (() => PageAgentOptions['tools'])
}

let service: PageAgentService | undefined
const active = new Map<LowCodePageAgentOptions, (() => void) | undefined>()

function register(options: LowCodePageAgentOptions): void {
  if (!service || active.get(options)) return
  active.set(options, service.register(options as PageAgentOptions))
}

/** 宿主提供 `std:page-agent` 后，把已挂载页面暂存的能力登记进同一份注册表。 */
export function attachLowCodePageAgentService(next: PageAgentService): () => void {
  service = next
  for (const options of active.keys()) register(options)
  return () => {
    if (service === next) service = undefined
    for (const [options, dispose] of active) {
      dispose?.()
      active.set(options, undefined)
    }
  }
}

/** 页面挂载时登记、卸载时撤销；服务尚未就绪时先暂存，到达后补登记。 */
export function registerLowCodePageAgent(options: LowCodePageAgentOptions): () => void {
  active.set(options, undefined)
  register(options)
  return () => {
    const dispose = active.get(options)
    active.delete(options)
    dispose?.()
  }
}
