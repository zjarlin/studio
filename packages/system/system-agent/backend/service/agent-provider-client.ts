/**
 * OpenAI 兼容服务商的两次出站调用：模型目录与 Responses 结构化输出。
 *
 * 与 JVM 的协议选择一致：优先 `POST /v1/responses` 的 `text.format`（json_schema），
 * 而不是 Chat Completions 的 `response_format`。迁移期 Sub2API 两种都支持，但
 * Responses 的 `output` 数组才是 Kotlin 解析的那一份；换成另一条路径会改变
 * 模型对 tools / reasoning 的行为。
 */
import { Single } from '@zjarlin/cordis-ext/backend'
import Ajv2020 from 'ajv/dist/2020.js'
import type { AgentDefinitionRow } from './agent-store.ts'
import type { AgentProviderModel, AgentStructuredOutput } from '../../shared/agent.ts'

/** JVM `PromptContextKt.outputLimit` 的默认档位。 */
const DEFAULT_MAX_OUTPUT_TOKENS = 8192
const MODELS_TIMEOUT_MS = 30_000
const STRUCTURED_OUTPUT_TIMEOUT_MS = 180_000

/** JVM 对模型请求失败给出的客户端文案；看起来像上游细节的错误不往前端透。 */
const MODEL_REQUEST_FAILED = '模型请求失败，请稍后重试；持续失败时请检查模型和连接配置。'
const INVALID_STRUCTURED_OUTPUT = '当前模型未返回有效的结构化结果，请重试或切换支持结构化输出的模型。'

export interface AgentProviderConnection {
  readonly baseUrl: string
  readonly apiKey: string
}

/** `AgentProviderClient` 的输入：已解密的连接 + 已启用的定义。 */
export interface StructuredOutputInvocation {
  readonly connection: AgentProviderConnection
  readonly definition: AgentDefinitionRow
  readonly input: Record<string, unknown>
}

@Single()
export class AgentProviderClient {
  /** 上游 `/v1/models`，结果按 id 去重排序。 */
  async models(baseUrlValue: string, apiKey: string): Promise<AgentProviderModel[]> {
    const baseUrl = normalizeBaseUrl(baseUrlValue)
    let response: Response
    try {
      response = await fetch(`${baseUrl}/v1/models`, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
      })
    } catch (error) {
      throw new Error(sanitizeError(error, apiKey) || '读取上游模型失败')
    }
    const payload = await readJson(response)
    if (!response.ok) {
      throw new Error(errorMessageOf(payload) || `读取上游模型失败（HTTP ${response.status}）`)
    }
    const data = payload !== null && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : null
    if (data === null) throw new Error('上游模型响应缺少 data 数组')
    const ids = data
      .map((item) => item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
        ? (item as { id: string }).id.trim()
        : '')
      .filter((id) => id.length > 0)
    return [...new Set(ids)].sort().map((id) => ({
      id,
      contextWindow: 128_000,
      contextWindowEstimated: true,
    }))
  }

  /** 调用 Responses API 并要求返回符合 schema 的 JSON。 */
  async structuredOutput(invocation: StructuredOutputInvocation): Promise<Record<string, unknown>> {
    const { connection, definition, input } = invocation
    const baseUrl = normalizeBaseUrl(connection.baseUrl)
    const output = definition.structuredOutput
    const systemPrompt = structuredSystemPrompt(definition.instructions, output)
    const body = {
      model: definition.modelCode,
      input: [
        { role: 'system', content: [{ type: 'input_text', text: systemPrompt }] },
        { role: 'user', content: [{ type: 'input_text', text: JSON.stringify(input) }] },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: output.name,
          schema: output.schema,
          strict: true,
        },
      },
      max_output_tokens: DEFAULT_MAX_OUTPUT_TOKENS,
    }
    let response: Response
    try {
      response = await fetch(`${baseUrl}/v1/responses`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${connection.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(STRUCTURED_OUTPUT_TIMEOUT_MS),
      })
    } catch {
      throw new Error(MODEL_REQUEST_FAILED)
    }
    const payload = await readJson(response)
    if (!response.ok) {
      // 模型不在上游目录时给可行动的提示（例如定义里还存着已下线的 gpt-5.4-mini）；
      // 其它失败仍用 JVM 的固定文案，避免把上游原文 / Key / 内部地址透给前端。
      const missing = await this.unavailableModelMessage(baseUrl, connection.apiKey, definition.modelCode)
      throw new Error(missing ?? MODEL_REQUEST_FAILED)
    }
    const raw = outputTextOf(payload)
    if (raw.trim().length === 0) throw new Error(INVALID_STRUCTURED_OUTPUT)
    let parsed: unknown
    try {
      parsed = JSON.parse(normalizeStructuredOutput(raw))
    } catch {
      throw new Error(INVALID_STRUCTURED_OUTPUT)
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error(INVALID_STRUCTURED_OUTPUT)
    }
    validateAgainstSchema(parsed, output.schema)
    return parsed as Record<string, unknown>
  }

  /**
   * 只在上游请求失败后调用：读一次模型目录，判断是不是「定义里的模型已不在目录」。
   * 目录读取失败时返回 `null`，让调用方退回固定文案，不让诊断逻辑覆盖真实错误。
   */
  private async unavailableModelMessage(baseUrl: string, apiKey: string, modelCode: string): Promise<string | null> {
    try {
      const catalog = await this.models(baseUrl, apiKey)
      if (catalog.some((model) => model.id === modelCode)) return null
      const examples = catalog.slice(0, 5).map((model) => model.id).join('、')
      return examples.length === 0
        ? `上游模型目录中没有 ${modelCode}，请在模型选择器里切换可用模型。`
        : `上游模型目录中没有 ${modelCode}，请在模型选择器里切换到可用模型（如 ${examples}）。`
    } catch {
      return null
    }
  }
}

/**
 * 规范化 Base URL：去空白、去尾部 `/`、再去尾部 `/v1`。
 *
 * 与 Kotlin `normalizeBaseUrl` 同义；调用方既可以填 `http://host:18080`，
 * 也可以填 `http://host:18080/v1`，最终都拼成 `/v1/...`。
 */
export function normalizeBaseUrl(value: string): string {
  const normalized = value.trim().replace(/\/+$/, '').replace(/\/v1$/, '')
  let url: URL
  try {
    url = new URL(normalized)
  } catch {
    throw new Error('Base URL 格式不正确')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Base URL 必须是 HTTP 或 HTTPS 地址')
  if (url.username.length > 0 || url.password.length > 0 || url.search.length > 0 || url.hash.length > 0) {
    throw new Error('Base URL 不能包含账号、查询参数或片段')
  }
  return normalized
}

/** 与 Kotlin `structuredSystemPrompt` 一致：instructions + 可选输出说明。 */
function structuredSystemPrompt(instructions: string, output: AgentStructuredOutput): string {
  const prompt = instructions.trim()
  const description = output.description?.trim() ?? ''
  return description.length === 0 ? prompt : `${prompt}\n\n输出说明：${description}`
}

/** 与 Kotlin `normalizeStructuredOutput` 一致：只剥最外层 ``` / ```json 围栏。 */
function normalizeStructuredOutput(raw: string): string {
  const normalized = raw.trim()
  if (!normalized.startsWith('```') || !normalized.endsWith('```')) return normalized
  return normalized
    .replace(/^```json/, '')
    .replace(/^```/, '')
    .replace(/```$/, '')
    .trim()
}

/** Responses 的 `output` 数组 → 纯文本；兼容顶层 `output_text` 与 Chat Completions。 */
function outputTextOf(payload: unknown): string {
  if (payload === null || typeof payload !== 'object') return ''
  const record = payload as Record<string, unknown>
  if (typeof record.output_text === 'string') return record.output_text
  const chunks: string[] = []
  if (Array.isArray(record.output)) {
    for (const item of record.output) {
      if (item === null || typeof item !== 'object') continue
      const output = item as Record<string, unknown>
      if (!Array.isArray(output.content)) continue
      for (const part of output.content) {
        if (part === null || typeof part !== 'object') continue
        const content = part as Record<string, unknown>
        if (
          (content.type === 'output_text' || content.type === 'text') &&
          typeof content.text === 'string'
        ) {
          chunks.push(content.text)
        }
      }
    }
  }
  if (chunks.length > 0) return chunks.join('')
  const choices = record.choices
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0]
    if (first !== null && typeof first === 'object') {
      const message = (first as { message?: unknown }).message
      if (message !== null && typeof message === 'object') {
        const content = (message as { content?: unknown }).content
        if (typeof content === 'string') return content
      }
    }
  }
  return ''
}

let validator: Ajv2020 | undefined

function validateAgainstSchema(value: unknown, schema: Record<string, unknown>): void {
  try {
    validator ??= new Ajv2020({ strict: false, allErrors: true })
    const validate = validator.compile(schema)
    if (!validate(value)) throw new Error('schema mismatch')
  } catch {
    throw new Error(INVALID_STRUCTURED_OUTPUT)
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function errorMessageOf(payload: unknown): string {
  if (payload === null || typeof payload !== 'object') return ''
  const error = (payload as { error?: unknown }).error
  if (error !== null && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message
  }
  return ''
}

function sanitizeError(error: unknown, apiKey: string): string {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return message.replaceAll(apiKey, '***').trim()
}
