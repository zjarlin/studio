import { fetchEventSource } from '@microsoft/fetch-event-source'
import { config } from '@/config/axios/config'
import { getAccessToken } from '@/utils/auth'
import request from '@/config/axios'

/** 智能体模型供应商设置，对应后端 /agent/settings。 */
export interface AgentProviderSettings {
  baseUrl: string
  apiKeyConfigured: boolean
  apiKeyMasked?: string | null
}

export interface AgentProviderSettingsCommand {
  baseUrl: string
  apiKey?: string
}

export interface AgentModelOption {
  id: string
  contextWindow: number
  contextWindowEstimated: boolean
}

export interface AgentDefinitionSettings {
  agentCode: string
  name: string
  modelCode: string
  instructions: string
  structuredOutput: { name: string; description?: string | null; schema: Record<string, any>; strict: boolean }
}

export interface AgentDefinitionSettingsCommand {
  modelCode: string
  instructions: string
  structuredOutput: { name: string; description?: string | null; schema: Record<string, any>; strict: boolean }
}

export const AgentSettingsApi = {
  get: async (): Promise<AgentProviderSettings> => {
    return await request.get({ url: '/agent/settings' })
  },
  update: async (data: AgentProviderSettingsCommand): Promise<AgentProviderSettings> => {
    return await request.put({ url: '/agent/settings', data })
  },
  models: async (): Promise<AgentModelOption[]> => {
    return await request.get({ url: '/agent/models' })
  },
  definition: async (agentCode: string): Promise<AgentDefinitionSettings> => {
    return await request.get({ url: `/agent/definitions/${agentCode}` })
  },
  updateDefinition: async (
    agentCode: string,
    data: AgentDefinitionSettingsCommand
  ): Promise<AgentDefinitionSettings> => {
    return await request.put({ url: `/agent/definitions/${agentCode}`, data })
  }
}

export interface AgentFunctionTool {
  type: 'function'
  name: string
  description?: string
  parameters: Record<string, any>
  strict?: boolean
}

export interface AgentResponsesRequest {
  model: string
  input: string | Record<string, any>[]
  instructions?: string
  metadata?: Record<string, string>
  maxToolCalls?: number
  tools?: AgentFunctionTool[]
  previousResponseId?: string
}

export interface AgentStreamHandlers {
  onDelta: (delta: string) => void
  onRun?: (label: string, state: string) => void
  onToolCall?: (name: string) => void
  onFunctionCall?: (call: PendingFunctionCall, responseId?: string) => void
  onDone: (responseId?: string) => void
  onError: (message: string) => void
}

export interface PendingFunctionCall {
  callId: string
  name: string
  arguments: string
}

/**
 * 调用 Agent Responses 流式协议。平台信封不适用于 /v1/responses，
 * 因此这里直接使用 SSE，并显式携带登录令牌。
 */
export async function streamAgentResponse(
  body: AgentResponsesRequest,
  handlers: AgentStreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const token = getAccessToken()
  let failed = false
  let responseId: string | undefined
  let pendingCall: PendingFunctionCall | undefined
  await fetchEventSource(`${config.base_url}/v1/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    openWhenHidden: true,
    signal,
    body: JSON.stringify({
      ...body,
      stream: true,
      store: true,
      ...(body.previousResponseId ? { previous_response_id: body.previousResponseId } : {})
    }),
    async onopen(response) {
      if (!response.ok) {
        failed = true
        handlers.onError(`智能体请求失败（HTTP ${response.status}）`)
        throw new Error(`agent request failed: ${response.status}`)
      }
    },
    onmessage(event) {
      if (!event.data || event.data === '[DONE]') return
      let payload: any
      try {
        payload = JSON.parse(event.data)
      } catch {
        return
      }
      switch (payload.type) {
        case 'response.created':
        case 'response.in_progress':
          responseId = payload.response?.id ?? responseId
          break
        case 'response.failed':
        case 'response.incomplete':
          failed = true
          handlers.onError(
            payload.response?.error?.message ??
              (payload.type === 'response.incomplete' ? '智能体未完成本次回答' : '智能体执行失败')
          )
          break
        case 'response.output_text.delta':
          if (typeof payload.delta === 'string') handlers.onDelta(payload.delta)
          break
        case 'agent.run':
          handlers.onRun?.(payload.label ?? '', payload.state ?? '')
          break
        case 'response.output_item.done':
          if (payload.item?.type === 'function_call') {
            pendingCall = {
              callId: payload.item.call_id,
              name: payload.item.name,
              arguments: payload.item.arguments
            }
          }
          break
        case 'response.function_call_arguments.done':
          // call_id 只在随后的 response.output_item.done 中提供，这里仅用于展示进度。
          if (typeof payload.name === 'string') handlers.onToolCall?.(payload.name)
          break
        case 'error':
          failed = true
          handlers.onError(payload.message ?? '智能体执行失败')
          break
        default:
          break
      }
    },
    onclose() {
      if (failed) return
      if (pendingCall) {
        handlers.onFunctionCall?.(pendingCall, responseId)
      } else {
        handlers.onDone(responseId)
      }
    },
    onerror(error) {
      failed = true
      if (signal.aborted) return
      handlers.onError(error instanceof Error ? error.message : '智能体连接中断')
      throw error
    }
  })
}
