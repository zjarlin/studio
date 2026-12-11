import { fetchEventSource } from '@microsoft/fetch-event-source'
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { appConfig } from '@zjarlin/config-center/host'
import { getAccessToken, getTenantId, getVisitTenantId } from '@zjarlin/system-auth/port'
// 租户头名取自平台线协议：入站侧（`system-auth` 的 `parseTenantHeaders`）读的是同一个符号。
import { TENANT_HEADER, VISIT_TENANT_HEADER } from '@zjarlin/platform-http-contract/shared'
import {
  normalizeChatOptions,
  normalizeConversationPage,
  normalizeHistoryMessages,
  normalizeModelOptions,
} from './protocol.mjs'
import type {
  ChatOptions,
  ChatStreamRequest,
  ConversationPage,
  ModelOption,
  WriteOperationReview,
} from './types'

/** 本组件需要的后台传输能力；实现由宿主经 `createAiAgentServices()` 注入。 */
export interface AiAgentTransport {
  get<T = any>(options: AiAgentRequestOptions): Promise<T>
  post<T = any>(options: AiAgentRequestOptions): Promise<T>
  delete<T = any>(options: AiAgentRequestOptions): Promise<T>
  upload<T = any>(options: AiAgentRequestOptions): Promise<T>
}

export interface AiAgentRequestOptions {
  url: string
  params?: Record<string, unknown> | object
  data?: unknown
  headers?: HeadersInit
  responseType?: string
  method?: string
  signal?: AbortSignal
  timeout?: number
  [key: string]: unknown
}

const joinUrl = (base: string, path: string): string =>
  `${(base || '').replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`

const resolveBasePath = (basePath?: string): string => (basePath || '/ai/agent').replace(/\/+$/, '')

const authHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {}
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const tenantId = getTenantId()
  if (tenantId) headers[TENANT_HEADER] = String(tenantId)
  const visitTenantId = getVisitTenantId()
  if (visitTenantId) headers[VISIT_TENANT_HEADER] = String(visitTenantId)
  return headers
}

export interface ChatStreamHandlers {
  body: ChatStreamRequest
  signal: AbortSignal
  onMessage: (raw: string) => void
  onError?: (error: unknown) => void
  onClose?: () => void
  basePath?: string
  apiBase?: string
}

export function createAiAgentApi(transport: AiAgentTransport) {
  const request = transport

  return {
  async getConversationPage(
    params: { pageNo: number; pageSize: number },
    basePath?: string,
  ): Promise<ConversationPage> {
    return normalizeConversationPage(
      await request.get({ url: `${resolveBasePath(basePath)}/conversations/page`, params }),
    )
  },

  async getMessageList(conversationId: string, basePath?: string): Promise<ReturnType<typeof normalizeHistoryMessages>> {
    return normalizeHistoryMessages(
      await request.post({
        url: `${resolveBasePath(basePath)}/memory/list-by-condition`,
        data: { recordType: 'CHAT', conversationId },
      }),
    )
  },

  async deleteConversation(conversationId: string, basePath?: string): Promise<void> {
    await request.delete({
      url: `${resolveBasePath(basePath)}/conversations/${encodeURIComponent(conversationId)}`,
    })
  },

  async getModels(basePath?: string): Promise<ModelOption[]> {
    return normalizeModelOptions(await request.get({ url: `${resolveBasePath(basePath)}/models` }))
  },

  async getOptions(basePath?: string): Promise<ChatOptions> {
    return normalizeChatOptions(await request.get({ url: `${resolveBasePath(basePath)}/options` }))
  },

  async executeWriteOperation(
    payload: { reviewId: string; operationType: string; tables: Array<{ key: string; rows: Array<Record<string, unknown>> }> },
    basePath?: string,
  ): Promise<{ status?: string; message?: string; issues?: WriteOperationReview['issues'] }> {
    return request.post({ url: `${resolveBasePath(basePath)}/write-operations/execute`, data: payload })
  },

  async cancelChatStream(runId: string, basePath?: string): Promise<void> {
    await request.post({ url: `${resolveBasePath(basePath)}/chat-stream/cancel`, data: { runId } })
  },

  async uploadAttachment(
    file: File,
    onProgress?: (progress: number) => void,
    uploadUrl = '/infra/file/upload',
  ): Promise<{ id: string; name?: string; type?: string; size?: number }> {
    const data = new FormData()
    data.append('file', file)
    const response = await request.upload({
      url: uploadUrl,
      data,
      onUploadProgress: (event: { loaded: number; total?: number }) => {
        if (!onProgress) return
        const total = event.total || file.size
        onProgress(Math.min(99, Math.round((event.loaded / total) * 100)))
      },
    })
    const payload = (response as { data?: Record<string, unknown> })?.data ?? response
    const id = payload?.id ?? payload?.fileId
    if (id === undefined || id === null) throw new Error('上传结果缺少文件 ID')
    return {
      id: String(id),
      name: typeof payload.name === 'string' ? payload.name : file.name,
      type: typeof payload.type === 'string' ? payload.type : file.type,
      size: typeof payload.size === 'number' ? payload.size : file.size,
    }
  },

  async chatStream({
    body,
    signal,
    onMessage,
    onError,
    onClose,
    basePath,
    apiBase,
  }: ChatStreamHandlers): Promise<void> {
    const url = joinUrl(apiBase ?? appConfig.apiBase ?? '', `${resolveBasePath(basePath)}/chat-stream`)
    await fetchEventSource(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...authHeaders(),
      },
      body: JSON.stringify(body),
      signal,
      openWhenHidden: true,
      async onopen(response) {
        if (response.ok) return
        const text = await response.text().catch(() => '')
        throw new Error(text || `对话请求失败（${response.status}）`)
      },
      onmessage(event) {
        if (event.data) onMessage(event.data)
      },
      onclose() {
        onClose?.()
      },
      onerror(error) {
        onError?.(error)
        throw error
      },
    })
  },
  }
}

/**
 * 包级默认实例：沿用历史的 `aiAgentApi.xxx()` 调用形状。
 *
 * 每个方法调用时才解析 `HOST_REQUEST_CLIENT`，不缓存 —— 宿主换 `apiBase`、401 刷新、
 * 演示数据路由都发生在策略层，缓存模块作用域会把它们全部吞掉。
 * 未装配时直接抛，比 `Cannot read properties of undefined` 好查。
 *
 * 需要显式注入传输（单测、独立预览、沙箱）时用 `createAiAgentApi(transport)`，
 * 不要在这个单例上打补丁。
 */
export const aiAgentApi = createAiAgentApi({
  get: <T = any>(options) => requiredRequest().get<T>(options),
  post: <T = any>(options) => requiredRequest().post<T>(options),
  delete: <T = any>(options) => requiredRequest().delete<T>(options),
  upload: <T = any>(options) => requiredRequest().upload<T>(options),
})

function requiredRequest(): RequestClient {
  const client = getServiceOptional<RequestClient>(HOST_REQUEST_CLIENT)
  if (!client) {
    throw new Error('[@zjarlin/system-agent-ui] 未装配请求实现：宿主需绑定 HOST_REQUEST_CLIENT')
  }
  return client
}
