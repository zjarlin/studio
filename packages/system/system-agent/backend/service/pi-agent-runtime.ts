/**
 * 页面助手运行期服务：把运行时保存的 OpenAI 兼容连接、智能体定义与页面提示词接到会话。
 *
 * Base URL / API Key 只来自 `/agent/settings` 写入的运行时设置表，并每次 `open()` 重新读取；
 * 不在代码、环境变量或额外配置文件中保留第二份模型连接。
 */
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { AgentCredentialCipher } from './agent-credential-cipher.ts'
import { AgentStore } from './agent-store.ts'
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
  /** 覆盖模型标识；缺省取智能体定义中的 modelCode。 */
  readonly model?: string
  /** 页面级提示词；与 agentCode 的 instructions 同时存在时，本项在前。 */
  readonly prompt?: string
  readonly context?: unknown
  readonly tools?: readonly PiAgentTool[]
  readonly thinkingLevel?: 'off' | 'low' | 'medium' | 'high'
  /** 运行时 wire API；页面助手缺省使用 Responses。 */
  readonly protocol?: 'responses' | 'chat-completions'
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
    /** 单元用例可替换会话打开函数；生产走 Pi SDK。 */
    @unmanaged() private readonly openSession: PiAgentSessionOpener = openPiAgentSession,
  ) {}

  /** 打开一次页面助手会话；调用方负责 `dispose()`。 */
  async open(request: PiAgentOpenRequest): Promise<PiAgentSessionHandle> {
    const definition = request.agentCode === undefined
      ? undefined
      : await this.store.enabledDefinition(requireText(request.agentCode, '智能体标识'))
    const connection = await this.connection()
    const model = requireText(
      firstText(request.model, definition?.modelCode),
      '模型标识（请在页面助手设置或智能体定义中填写）',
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
      ...(request.protocol === undefined ? {} : { protocol: request.protocol }),
    })
  }

  /** 只读运行时设置；每次会话重新读取，因此保存后无需重启。 */
  private async connection(): Promise<{ baseUrl: string; apiKey: string }> {
    const settings = await this.store.settings()
    const baseUrl = textOf(settings?.baseUrl)
    const missing: string[] = []
    if (baseUrl === '') missing.push('Base URL')
    if (settings === null || textOf(settings.encryptedApiKey) === '') missing.push('API Key')
    if (missing.length > 0) {
      throw platformError(
        'validation',
        `页面助手缺少 ${missing.join('、')}；请打开页面助手「设置」并保存`,
      )
    }
    let apiKey: string
    try {
      apiKey = requireText(await this.cipher.decrypt(settings!.encryptedApiKey), 'API Key')
    } catch {
      throw platformError('validation', '已保存的 API Key 无法解密，请在页面助手「设置」中重新保存')
    }
    return { baseUrl: requireText(baseUrl, 'Base URL'), apiKey }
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
