import {
  createPiAgentSession,
  loadPiAgentSdk,
  type PiChatRuntime,
  type PiAgentSessionHandle,
  type PiAgentTool,
} from '@zjarlin/system-agent-ui/backend/pi-agent-core'

export interface ShellPiConfig {
  readonly baseUrl?: string
  readonly apiKey?: string
  readonly model?: string
}

export interface ShellPiRuntimeOptions {
  readonly loadCodexConfig?: () => Promise<ShellPiConfig | undefined>
  readonly defaultModel?: string
}

/**
 * 壳的 Pi 模型凭据：只按当前租户从服务端配置中动态读取；
 * 浏览器不会拿到 Base URL 或 API Key 的明文。
 */
export class ShellPiRuntime implements PiChatRuntime {
  constructor(
    private readonly loadTenantConfig: (tenant: string) => Promise<ShellPiConfig | undefined>,
    private readonly options: ShellPiRuntimeOptions = {},
  ) {}

  async open(request: {
    tenant?: string
    agentCode?: string
    model?: string
    prompt?: string
    context?: unknown
    tools?: readonly PiAgentTool[]
  }): Promise<PiAgentSessionHandle> {
    if (request.agentCode !== undefined && request.agentCode.trim() !== '') {
      throw new Error('当前宿主未配置智能体定义；请留空 agentCode 并使用页面模型或宿主默认模型')
    }
    let saved: ShellPiConfig | undefined
    const tenant = request.tenant?.trim() ?? ''
    if (tenant !== '') {
      try {
        saved = await this.loadTenantConfig(tenant)
      } catch {
        throw new Error('页面助手配置读取失败')
      }
    }
    let codex: ShellPiConfig | undefined
    if (this.options.loadCodexConfig) {
      try {
        codex = await this.options.loadCodexConfig()
      } catch (error) {
        throw new Error('Codex 配置读取失败', { cause: error })
      }
    }
    const baseUrl = saved?.baseUrl?.trim() || codex?.baseUrl?.trim() || ''
    const apiKey = saved?.apiKey?.trim() || codex?.apiKey?.trim() || ''
    if (baseUrl === '' || apiKey === '') {
      throw new Error('页面助手未启用：请在设置中心填写 Base URL 和 API Key，或配置可用的 Codex 模型供应商')
    }
    const model = request.model?.trim()
      || saved?.model?.trim()
      || this.options.defaultModel?.trim()
      || codex?.model?.trim()
      || ''
    if (model === '') {
      throw new Error('页面助手缺少模型：请在设置中心的页面助手配置中填写模型')
    }
    const sdk = await loadPiAgentSdk()
    return createPiAgentSession(sdk, {
      baseUrl,
      apiKey,
      model,
      prompt: request.prompt ?? '',
      ...(request.context === undefined ? {} : { context: request.context }),
      ...(request.tools === undefined ? {} : { tools: request.tools }),
    })
  }
}
