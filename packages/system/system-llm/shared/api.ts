import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import {
  LlmService,
  type FormFillReqVO,
  type FormFillRespVO,
  type LlmConfigVO,
  type LlmPromptVO
} from './index.ts'

/** LLM 资源的 HTTP 默认实现。 */
@Single(LlmService)
export class HttpLlmService extends LlmService {
  readonly config
  readonly prompt
  readonly agent

  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
    this.config = {
      getPage: (params: PageQuery) =>
        this.request.get<PageResult<LlmConfigVO>>({ url: '/system/llm-config/page', params }),
      get: (id: number) => this.request.get<LlmConfigVO>({ url: '/system/llm-config/get?id=' + id }),
      create: (data: LlmConfigVO) => this.request.post({ url: '/system/llm-config/create', data }),
      update: (data: LlmConfigVO) => this.request.put({ url: '/system/llm-config/update', data }),
      delete: (id: number) => this.request.delete({ url: '/system/llm-config/delete?id=' + id }),
      getSimpleList: () => this.request.get<LlmConfigVO[]>({ url: '/system/llm-config/simple-list' }),
      test: (data: Partial<LlmConfigVO>) =>
        this.request.post({ url: '/system/llm-config/test', data }),
      revealApiKey: (id: number) =>
        this.request.get<string>({ url: '/system/llm-config/reveal-api-key?id=' + id })
    }
    this.prompt = {
      getPage: (params: PageQuery) =>
        this.request.get<PageResult<LlmPromptVO>>({ url: '/system/llm-prompt/page', params }),
      get: (id: number) => this.request.get<LlmPromptVO>({ url: '/system/llm-prompt/get?id=' + id }),
      create: (data: LlmPromptVO) => this.request.post({ url: '/system/llm-prompt/create', data }),
      update: (data: LlmPromptVO) => this.request.put({ url: '/system/llm-prompt/update', data }),
      delete: (id: number) => this.request.delete({ url: '/system/llm-prompt/delete?id=' + id }),
      getSimpleList: () => this.request.get<LlmPromptVO[]>({ url: '/system/llm-prompt/simple-list' })
    }
    this.agent = {
      fillForm: (data: FormFillReqVO) =>
        this.request.post<FormFillRespVO>({ url: '/system/llm-agent/form-fill', data })
    }
  }
}
