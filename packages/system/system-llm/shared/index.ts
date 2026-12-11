import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** LLM 服务商配置。 */
export interface LlmConfigVO {
  id?: number
  name: string
  provider: 'OPENAI' | 'ANTHROPIC'
  baseUrl?: string
  apiKey?: string
  model: string
  status: number
  defaultFlag?: boolean
  sort?: number
  timeoutMs?: number
  temperature?: number
  maxTokens?: number
  remark?: string
  createTime?: Date
}

/** LLM 提示词。 */
export interface LlmPromptVO {
  id?: number
  code: string
  name: string
  systemPrompt: string
  userPromptTemplate: string
  status: number
  remark?: string
  createTime?: Date
}

/** 表单字段选项。 */
export interface FormFieldOption {
  label: string
  value: string | number | boolean
  aliases?: string[]
}

/** 表单字段。 */
export interface FormField {
  field: string
  label: string
  type?: string
  required?: boolean
  readonly?: boolean
  disabled?: boolean
  options?: FormFieldOption[]
  description?: string
}

/** 表单智能填充请求。 */
export interface FormFillReqVO {
  formKey: string
  formName: string
  modelConfigId?: number
  userInput: string
  currentValues?: Record<string, unknown>
  fields: FormField[]
}

/** 表单智能填充响应。 */
export interface FormFillRespVO {
  values: Record<string, unknown>
  filledFields: string[]
  warnings: string[]
  provider: string
  model: string
}

/** 模型配置资源。 */
export interface LlmConfigService {
  getPage(params: PageQuery): Promise<PageResult<LlmConfigVO>>
  get(id: number): Promise<LlmConfigVO>
  create(data: LlmConfigVO): Promise<unknown>
  update(data: LlmConfigVO): Promise<unknown>
  delete(id: number): Promise<unknown>
  getSimpleList(): Promise<LlmConfigVO[]>
  test(data: Partial<LlmConfigVO>): Promise<unknown>
  revealApiKey(id: number): Promise<string>
}

/** 提示词资源。 */
export interface LlmPromptService {
  getPage(params: PageQuery): Promise<PageResult<LlmPromptVO>>
  get(id: number): Promise<LlmPromptVO>
  create(data: LlmPromptVO): Promise<unknown>
  update(data: LlmPromptVO): Promise<unknown>
  delete(id: number): Promise<unknown>
  getSimpleList(): Promise<LlmPromptVO[]>
}

/** LLM 智能能力。 */
export interface LlmAgentService {
  fillForm(data: FormFillReqVO): Promise<FormFillRespVO>
}

/** LLM 领域服务。 */
export abstract class LlmService {
  abstract readonly config: LlmConfigService
  abstract readonly prompt: LlmPromptService
  abstract readonly agent: LlmAgentService
}
