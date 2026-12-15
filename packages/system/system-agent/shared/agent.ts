/**
 * `/agent/*` 的线协议类型。
 *
 * 字段名与 Kotlin `AgentDefinitionSettingsView` / `AgentProviderSettingsView` /
 * `AgentProviderModel` 逐字对齐；前端 `scada-3d` 与 `scada-ui` 已按这份形状解析。
 * 这里不引入任何 UI 依赖，后端与前端共用同一份契约。
 */

/** `GET /agent/settings` 的响应。`apiKeyMasked` 只暴露末四位。 */
export interface AgentProviderSettings {
  readonly baseUrl: string
  readonly apiKeyConfigured: boolean
  readonly apiKeyMasked: string | null
}

/** `GET /agent/models` 的元素。上游未给出上下文窗口时按 128k 估算。 */
export interface AgentProviderModel {
  readonly id: string
  readonly contextWindow: number
  readonly contextWindowEstimated: boolean
}

/**
 * 严格 JSON Schema 结构化输出契约。
 *
 * `schema` 是任意 draft 2020-12 JSON Schema；后端只校验根节点必须是 object，
 * 细节交给 JSON Schema 校验器。
 */
export interface AgentStructuredOutput {
  readonly name: string
  readonly description: string | null
  readonly schema: Record<string, unknown>
  readonly strict: boolean
}

/** `GET/PUT /agent/definitions/{agentCode}` 的响应。 */
export interface AgentDefinitionSettings {
  readonly agentCode: string
  readonly name: string
  readonly modelCode: string
  readonly instructions: string
  readonly structuredOutput: AgentStructuredOutput
}

/** `PUT /agent/definitions/{agentCode}` 的请求体。 */
export interface AgentDefinitionCommand {
  readonly modelCode: string
  readonly instructions: string
  readonly structuredOutput: AgentStructuredOutput
}

/** `POST /agent/structured-output` 的请求体。 */
export interface AgentStructuredOutputRequest {
  readonly agentCode: string
  readonly input: Record<string, unknown>
}

/** `PUT /agent/settings` 的请求体。 */
export interface AgentProviderSettingsCommand {
  readonly baseUrl: string
  readonly apiKey?: string
}

/** 页面级助手提示词（持久化在 `platform_agent_definition`，agentCode = `page:<pageKey>`）。 */
export interface AgentPagePrompt {
  readonly pageKey: string
  readonly prompt: string
  readonly modelCode: string
}

/** PUT /agent/page-prompt 的请求体。 */
export interface AgentPagePromptCommand {
  readonly pageKey: string
  readonly prompt: string
  readonly modelCode?: string
}
