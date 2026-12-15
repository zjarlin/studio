/**
 * Pi Agent 运行期服务：把平台已保存的服务商设置、智能体定义与页面提示词接到 Pi 会话。
 *
 * 页面助手只需要提供「当前页面的提示词、上下文与白名单工具」；Base URL / API Key / 模型来自
 * 平台设置（或已有 agentCode 定义），不经过浏览器。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { AgentCredentialCipher } from './agent-credential-cipher.ts'
import { AgentStore } from './agent-store.ts'
import {
  createPiAgentSession,
  loadPiAgentSdk,
  type PiAgentSessionHandle,
  type PiAgentTool,
} from './pi-agent-session.ts'

export interface PiAgentOpenRequest {
  /** 已配置的智能体定义 code；提供时复用其 modelCode/instructions。 */
  readonly agentCode?: string
  /** 覆盖模型标识；缺省取 agentCode 定义。 */
  readonly model?: string
  /** 页面级提示词；与 agentCode 的 instructions 同时存在时，本项在前。 */
  readonly prompt?: string
  readonly context?: unknown
  readonly tools?: readonly PiAgentTool[]
  readonly thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
}

@Single()
export class PiAgentRuntime {
  constructor(
    @inject(AgentStore) private readonly store: AgentStore,
    @inject(AgentCredentialCipher) private readonly cipher: AgentCredentialCipher,
  ) {}

  /** 打开一次页面助手会话；调用方负责 `dispose()`。 */
  async open(request: PiAgentOpenRequest): Promise<PiAgentSessionHandle> {
    const connection = await this.connection()
    const definition = request.agentCode === undefined
      ? undefined
      : await this.store.enabledDefinition(requireText(request.agentCode, '智能体标识'))
    const model = requireText(
      request.model ?? definition?.modelCode ?? '',
      '模型标识（或在智能体定义中配置模型）',
    )
    const prompt = [request.prompt?.trim() ?? '', definition?.instructions.trim() ?? '']
      .filter((part) => part !== '')
      .join('\n\n')
    const sdk = await loadPiAgentSdk()
    return createPiAgentSession(sdk, {
      baseUrl: connection.baseUrl,
      apiKey: connection.apiKey,
      model,
      prompt,
      ...(request.context === undefined ? {} : { context: request.context }),
      ...(request.tools === undefined ? {} : { tools: request.tools }),
      ...(request.thinkingLevel === undefined ? {} : { thinkingLevel: request.thinkingLevel }),
    })
  }

  private async connection(): Promise<{ baseUrl: string; apiKey: string }> {
    const row = await this.store.settings()
    if (row === null) throw platformError('validation', '请先在智能体设置中保存 API Key 和 Base URL')
    let apiKey: string
    try {
      apiKey = await this.cipher.decrypt(row.encryptedApiKey)
    } catch {
      throw platformError('validation', '已保存的 API Key 无法解密，请重新保存')
    }
    return { baseUrl: row.baseUrl, apiKey }
  }
}

function requireText(value: string, what: string): string {
  const text = value.trim()
  if (text === '') throw platformError('validation', `${what}不能为空`)
  return text
}
