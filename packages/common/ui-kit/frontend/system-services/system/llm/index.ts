import type { SystemPageParam, SystemTransport } from '../../transport.ts'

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

export interface FormFieldOption {
  label: string
  value: string | number | boolean
  aliases?: string[]
}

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

export interface FormFillReqVO {
  formKey: string
  formName: string
  modelConfigId?: number
  userInput: string
  currentValues?: Record<string, any>
  fields: FormField[]
}

export interface FormFillRespVO {
  values: Record<string, any>
  filledFields: string[]
  warnings: string[]
  provider: string
  model: string
}

/**
 * createLlmApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createLlmApi(transport: SystemTransport) {
  const request = transport

  const config = {
    getPage: async (params: SystemPageParam) => {
      return await request.get({ url: '/system/llm-config/page', params })
    },
    get: async (id: number) => {
      return await request.get({ url: '/system/llm-config/get?id=' + id })
    },
    create: async (data: LlmConfigVO) => {
      return await request.post({ url: '/system/llm-config/create', data })
    },
    update: async (data: LlmConfigVO) => {
      return await request.put({ url: '/system/llm-config/update', data })
    },
    delete: async (id: number) => {
      return await request.delete({ url: '/system/llm-config/delete?id=' + id })
    },
    getSimpleList: async (): Promise<LlmConfigVO[]> => {
      return await request.get({ url: '/system/llm-config/simple-list' })
    },
    test: async (data: Partial<LlmConfigVO>) => {
      return await request.post({ url: '/system/llm-config/test', data })
    },
    revealApiKey: async (id: number) => {
      return await request.get({ url: '/system/llm-config/reveal-api-key?id=' + id })
    }
  }

  const prompt = {
    getPage: async (params: SystemPageParam) => {
      return await request.get({ url: '/system/llm-prompt/page', params })
    },
    get: async (id: number) => {
      return await request.get({ url: '/system/llm-prompt/get?id=' + id })
    },
    create: async (data: LlmPromptVO) => {
      return await request.post({ url: '/system/llm-prompt/create', data })
    },
    update: async (data: LlmPromptVO) => {
      return await request.put({ url: '/system/llm-prompt/update', data })
    },
    delete: async (id: number) => {
      return await request.delete({ url: '/system/llm-prompt/delete?id=' + id })
    },
    getSimpleList: async (): Promise<LlmPromptVO[]> => {
      return await request.get({ url: '/system/llm-prompt/simple-list' })
    }
  }

  const agent = {
    fillForm: async (data: FormFillReqVO): Promise<FormFillRespVO> => {
      return await request.post({ url: '/system/llm-agent/form-fill', data })
    }
  }

  return {
    config,
    prompt,
    agent,
  }
}
