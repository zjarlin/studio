/**
 * Pi Agent 运行期服务：把配置中心的模型连接、智能体定义与页面提示词接到 Pi 会话。
 *
 * 页面助手只需要提供「当前页面的提示词、上下文与白名单工具」；Base URL / API Key / 模型
 * 每次 `open()` 从配置中心动态读取（`PI_BASE_URL` / `PI_API_KEY` / `PI_MODEL`），保存后立即
 * 生效；未在配置中心配置时回退旧表 `platform_agent_provider_settings`，不经过浏览器。
 */
import { ConfigCenterService } from '@zjarlin/config-center/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { AgentCredentialCipher } from './agent-credential-cipher.ts'
import { AgentStore, type AgentProviderSettingsRow } from './agent-store.ts'
import {
  createPiAgentSession,
  loadPiAgentSdk,
  type PiAgentSessionConfig,
  type PiAgentSessionHandle,
  type PiAgentTool,
} from './pi-agent-session.ts'

export interface PiAgentOpenRequest {
  /** 已配置的智能体定义 code；提供时复用其 modelCode/instructions。 */
  readonly agentCode?: string
  /** 覆盖模型标识；缺省取配置中心 `PI_MODEL`，再取 agentCode 定义。 */
  readonly model?: string
  /** 页面级提示词；与 agentCode 的 instructions 同时存在时，本项在前。 */
  readonly prompt?: string
  readonly context?: unknown
  readonly tools?: readonly PiAgentTool[]
  readonly thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
}

type PiAgentSessionOpener = (config: PiAgentSessionConfig) => Promise<PiAgentSessionHandle>

async function openPiAgentSession(config: PiAgentSessionConfig): Promise<PiAgentSessionHandle> {
  const sdk = await loadPiAgentSdk()
  return createPiAgentSession(sdk, config)
}

@Single()
export class PiAgentRuntime {
  constructor(
    @inject(AgentStore) private readonly store: AgentStore,
    @inject(AgentCredentialCipher) private readonly cipher: AgentCredentialCipher,
    @inject(ConfigCenterService) private readonly center: ConfigCenterService,
    /** 单元用例可替换会话打开函数；生产走 Pi SDK。 */
    @unmanaged() private readonly openSession: PiAgentSessionOpener = openPiAgentSession,
  ) {}

  /** 打开一次页面助手会话；调用方负责 `dispose()`。 */
  async open(request: PiAgentOpenRequest): Promise<PiAgentSessionHandle> {
    const env = await this.center.listEnv()
    const connection = await this.connection(env)
    const definition = request.agentCode === undefined
      ? undefined
      : await this.store.enabledDefinition(requireText(request.agentCode, '智能体标识'))
    const model = requireText(
      firstText(request.model, env.PI_MODEL, definition?.modelCode),
      '模型标识（PI_MODEL 或智能体定义中的模型）',
    )
    const prompt = [request.prompt?.trim() ?? '', definition?.instructions.trim() ?? '']
      .filter((part) => part !== '')
      .join('\n\n')
    return this.openSession({
      baseUrl: connection.baseUrl,
      apiKey: connection.apiKey,
      model,
      prompt,
      ...(request.context === undefined ? {} : { context: request.context }),
      ...(request.tools === undefined ? {} : { tools: request.tools }),
      ...(request.thinkingLevel === undefined ? {} : { thinkingLevel: request.thinkingLevel }),
    })
  }

  private async connection(env: Readonly<Record<string, string>>): Promise<{ baseUrl: string; apiKey: string }> {
    let loaded = false
    let settings: AgentProviderSettingsRow | null = null
    const legacySettings = async () => {
      if (!loaded) {
        settings = await this.store.settings()
        loaded = true
      }
      return settings
    }

    // 配置中心优先；每次 open 都重新读取，保存后立即生效。
    const centerBaseUrl = textOf(env.PI_BASE_URL)
    const baseUrl = centerBaseUrl !== '' ? centerBaseUrl : textOf((await legacySettings())?.baseUrl)

    const centerApiKey = textOf(env.PI_API_KEY)
    let apiKey = centerApiKey
    if (apiKey === '') {
      const row = await legacySettings()
      if (row !== null) {
        try {
          apiKey = textOf(await this.cipher.decrypt(row.encryptedApiKey))
        } catch {
          throw platformError('validation', '已保存的 API Key 无法解密，请重新保存')
        }
      }
    }

    const missing: string[] = []
    if (baseUrl === '') missing.push('PI_BASE_URL')
    if (apiKey === '') missing.push('PI_API_KEY')
    if (missing.length > 0) {
      throw platformError(
        'validation',
        `Pi 模型配置缺少 ${missing.join('、')}；请在「设置中心 → 配置中心 → 智能体 / Pi」中配置`,
      )
    }
    return { baseUrl, apiKey }
  }
}

function textOf(value: string | undefined): string {
  return value?.trim() ?? ''
}

function firstText(...values: readonly (string | undefined)[]): string {
  for (const value of values) {
    const text = textOf(value)
    if (text !== '') return text
  }
  return ''
}

function requireText(value: string, what: string): string {
  const text = value.trim()
  if (text === '') throw platformError('validation', `${what}不能为空`)
  return text
}
