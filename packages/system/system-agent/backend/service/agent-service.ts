/**
 * `/agent/*` 的应用服务：把「设置 / 定义 / 模型目录 / 结构化输出」四组动作
 * 串起来，校验口径逐条对齐 Kotlin `AgentConversationServiceImpl` 与
 * `AgentDefinitionSettingsServiceImpl`。
 *
 * 控制器只做鉴权、取路径参数与解析 JSON；所有业务校验和错误文案都在这里。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { isPlatformError, platformError } from '@zjarlin/platform-http-contract/shared'
import type {
  AgentDefinitionCommand,
  AgentDefinitionSettings,
  AgentPagePrompt,
  AgentPagePromptCommand,
  AgentProviderModel,
  AgentProviderSettings,
  AgentProviderSettingsCommand,
  AgentStructuredOutput,
  AgentStructuredOutputRequest,
} from '../../shared/agent.ts'
import { AgentCredentialCipher } from './agent-credential-cipher.ts'
import { AgentProviderClient, normalizeBaseUrl } from './agent-provider-client.ts'
import { AgentStore, type AgentDefinitionRow, type AgentProviderSettingsRow } from './agent-store.ts'

const DEFAULT_BASE_URL = 'https://api.openai.com'
const OUTPUT_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/
const MAX_MODEL_CODE_LENGTH = 255

@Single()
export class AgentService {
  constructor(
    @inject(AgentStore) private readonly store: AgentStore,
    @inject(AgentProviderClient) private readonly provider: AgentProviderClient,
    @inject(AgentCredentialCipher) private readonly cipher: AgentCredentialCipher,
  ) {}

  /** GET /agent/settings：没有行时仍返回默认 Base URL，前端据此渲染表单。 */
  async settings(): Promise<AgentProviderSettings> {
    const row = await this.store.settings()
    if (row === null) {
      return { baseUrl: DEFAULT_BASE_URL, apiKeyConfigured: false, apiKeyMasked: null }
    }
    try {
      const apiKey = await this.cipher.decrypt(row.encryptedApiKey)
      return { baseUrl: row.baseUrl, apiKeyConfigured: true, apiKeyMasked: this.cipher.mask(apiKey) }
    } catch {
      // 密文换了 JWT_SECRET 或来自别的部署：让用户重新保存，而不是整页 500。
      return { baseUrl: row.baseUrl, apiKeyConfigured: false, apiKeyMasked: null }
    }
  }

  /** PUT /agent/settings：空 Key 保留旧值；首次保存必须带 Key。 */
  async saveSettings(command: AgentProviderSettingsCommand, userId: number): Promise<AgentProviderSettings> {
    const baseUrl = validateBaseUrl(command.baseUrl)
    const apiKey = typeof command.apiKey === 'string' ? command.apiKey.trim() : ''
    const current = await this.store.settings()
    if (apiKey.length === 0 && current === null) {
      throw platformError('validation', '首次保存必须填写 API Key')
    }
    const encryptedApiKey = apiKey.length === 0
      ? current!.encryptedApiKey
      : await this.cipher.encrypt(apiKey)
    const saved = await this.store.saveSettings(baseUrl, encryptedApiKey, userId)
    return viewOfSettings(saved, await this.cipher.decrypt(saved.encryptedApiKey), this.cipher)
  }

  /** GET /agent/models：上游目录；未配置时与 JVM 同文案。 */
  async models(): Promise<AgentProviderModel[]> {
    const connection = await this.requireConnection('请先在设置中保存 API Key 和 Base URL')
    try {
      return await this.provider.models(connection.baseUrl, connection.apiKey)
    } catch (error) {
      throw asValidation(error, '读取上游模型失败')
    }
  }

  /** GET /agent/definitions/{agentCode}。 */
  async definition(agentCode: string): Promise<AgentDefinitionSettings> {
    const code = requireAgentCode(agentCode)
    const row = await this.store.definition(code)
    if (row === null) throw platformError('notFound', `结构化输出配置不存在：${code}`)
    return viewOfDefinition(row)
  }

  /** PUT /agent/definitions/{agentCode}：只改模型、提示词、输出 Schema。 */
  async updateDefinition(agentCode: string, command: AgentDefinitionCommand, userId: number): Promise<AgentDefinitionSettings> {
    const code = requireAgentCode(agentCode)
    const normalized = normalizeDefinition(command)
    const saved = await this.store.updateDefinition(
      code,
      normalized.modelCode,
      normalized.instructions,
      normalized.structuredOutput,
      userId,
    )
    return viewOfDefinition(saved)
  }

  /** GET /agent/page-prompt：页面级提示词；不存在时返回空提示词（前端可直接编辑）。 */
  async pagePrompt(pageKey: string): Promise<AgentPagePrompt> {
    const key = requirePageKey(pageKey)
    const row = await this.store.pagePrompt(key)
    return row === null ? { pageKey: key, prompt: '', modelCode: '' } : row
  }

  /** PUT /agent/page-prompt：保存页面级提示词；模型可留空沿用已有值。 */
  async savePagePrompt(command: AgentPagePromptCommand, userId: number): Promise<AgentPagePrompt> {
    const key = requirePageKey(command.pageKey)
    const prompt = typeof command.prompt === 'string' ? command.prompt : ''
    if (prompt.length > 32_000) throw platformError('validation', '页面提示词不能超过 32000 个字符')
    const modelCode = typeof command.modelCode === 'string' ? command.modelCode.trim() : undefined
    if (modelCode !== undefined && modelCode.length > MAX_MODEL_CODE_LENGTH) {
      throw platformError('validation', `模型标识不能超过 ${MAX_MODEL_CODE_LENGTH} 个字符`)
    }
    return this.store.savePagePrompt(key, prompt, modelCode === '' ? undefined : modelCode, userId)
  }

  /** POST /agent/structured-output：按定义调用上游并校验返回 JSON。 */
  async structuredOutput(request: AgentStructuredOutputRequest): Promise<Record<string, unknown>> {
    const agentCode = requireAgentCode(request.agentCode)
    if (request.input === null || typeof request.input !== 'object' || Array.isArray(request.input)) {
      throw platformError('validation', '结构化生成输入不能为空')
    }
    const input = request.input as Record<string, unknown>
    if (Object.keys(input).length === 0) {
      throw platformError('validation', '结构化生成输入不能为空')
    }
    const definition = await this.store.enabledDefinition(agentCode)
    if (definition === null) throw platformError('notFound', `结构化输出配置不存在：${agentCode}`)
    const connection = await this.requireConnection('请先在智能体设置中保存 API Key 和 Base URL')
    try {
      return await this.provider.structuredOutput({ connection, definition, input })
    } catch (error) {
      throw asValidation(error, '模型请求失败，请稍后重试；持续失败时请检查模型和连接配置。')
    }
  }

  private async requireConnection(emptyMessage: string): Promise<{ baseUrl: string; apiKey: string }> {
    const row = await this.store.settings()
    if (row === null) throw platformError('validation', emptyMessage)
    let apiKey: string
    try {
      apiKey = await this.cipher.decrypt(row.encryptedApiKey)
    } catch {
      throw platformError('validation', '已保存的 API Key 无法解密，请重新保存')
    }
    return { baseUrl: row.baseUrl, apiKey }
  }
}

function viewOfSettings(row: AgentProviderSettingsRow, apiKey: string, cipher: AgentCredentialCipher): AgentProviderSettings {
  return { baseUrl: row.baseUrl, apiKeyConfigured: true, apiKeyMasked: cipher.mask(apiKey) }
}

function viewOfDefinition(row: AgentDefinitionRow): AgentDefinitionSettings {
  return {
    agentCode: row.agentCode,
    name: row.name,
    modelCode: row.modelCode,
    instructions: row.instructions,
    structuredOutput: row.structuredOutput,
  }
}

function requirePageKey(value: string): string {
  const normalized = value.trim()
  if (normalized.length === 0) throw platformError('validation', '页面标识不能为空')
  if (normalized.length > 120) throw platformError('validation', '页面标识不能超过 120 个字符')
  return normalized
}

function requireAgentCode(value: string): string {
  const normalized = value.trim()
  if (normalized.length === 0) throw platformError('validation', '智能体标识不能为空')
  return normalized
}

/** 与 Kotlin `AgentDefinitionSettingsServiceImpl.normalized` 同口径。 */
function normalizeDefinition(command: AgentDefinitionCommand): AgentDefinitionCommand {
  const modelCode = typeof command.modelCode === 'string' ? command.modelCode.trim() : ''
  const instructions = typeof command.instructions === 'string' ? command.instructions.trim() : ''
  const output = command.structuredOutput
  if (output === null || typeof output !== 'object' || Array.isArray(output)) {
    throw platformError('validation', '结构化输出配置不能为空')
  }
  const name = typeof output.name === 'string' ? output.name.trim() : ''
  if (modelCode.length === 0) throw platformError('validation', '请选择模型')
  if (modelCode.length > MAX_MODEL_CODE_LENGTH) throw platformError('validation', '模型标识不能超过 255 个字符')
  if (instructions.length === 0) throw platformError('validation', '系统提示词不能为空')
  if (!OUTPUT_NAME_PATTERN.test(name)) {
    throw platformError('validation', '输出名称必须是 1 到 64 位英文、数字、下划线或连字符')
  }
  if (output.schema === null || typeof output.schema !== 'object' || Array.isArray(output.schema) || output.schema.type !== 'object') {
    throw platformError('validation', '输出 Schema 根节点 type 必须是 object')
  }
  const description = typeof output.description === 'string' ? output.description.trim() : ''
  const normalizedOutput: AgentStructuredOutput = {
    name,
    description: description.length === 0 ? null : description,
    schema: output.schema,
    // JVM 在写入时强制 strict=true，不信任客户端传值。
    strict: true,
  }
  return { modelCode, instructions, structuredOutput: normalizedOutput }
}

function validateBaseUrl(value: string): string {
  try {
    return normalizeBaseUrl(value)
  } catch (error) {
    throw platformError('validation', error instanceof Error ? error.message : 'Base URL 格式不正确')
  }
}

/** 把服务层普通 Error 翻成旧协议的 400 信封；已经是平台错误则原样抛出。 */
function asValidation(error: unknown, fallback: string): Error {
  if (isPlatformError(error)) return error
  const message = error instanceof Error ? error.message.trim() : ''
  if (message.length === 0) return platformError('validation', fallback)
  return platformError('validation', message)
}
