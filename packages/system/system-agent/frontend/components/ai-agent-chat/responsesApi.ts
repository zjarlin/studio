import { fetchEventSource, type FetchEventSourceInit } from '@microsoft/fetch-event-source'
import { parseResponsesEvent, responsesEndpoint } from './responses.mjs'
import type { ResponsesEvent } from './responses.mjs'

export interface ResponsesStreamOptions {
  baseUrl: string
  apiKey: string
  body: unknown
  signal: AbortSignal
  onEvent: (event: ResponsesEvent) => void
  onError?: (error: unknown) => void
  onClose?: () => void
}

const messageFromBody = (text: string): string => {
  if (!text) return ''
  try {
    const payload = JSON.parse(text) as { error?: { message?: string }; message?: string }
    return payload.error?.message || payload.message || text
  } catch {
    return text.slice(0, 200)
  }
}

/** 浏览器直连 `${baseUrl}/responses`，不经过任何后台中转。 */
export interface ResponsesApiFetcher {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  eventSource: typeof fetchEventSource
}

export function createResponsesApi(fetcher: ResponsesApiFetcher) {
  const endpoint = (baseUrl: string): string => responsesEndpoint(baseUrl, 'responses')

  const api = {
    endpoint(baseUrl: string): string {
      return endpoint(baseUrl)
    },

    async stream({ baseUrl, apiKey, body, signal, onEvent, onError, onClose }: ResponsesStreamOptions): Promise<void> {
      const url = endpoint(baseUrl)
      const options: FetchEventSourceInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
      openWhenHidden: true,
      async onopen(response) {
        const contentType = response.headers.get('content-type') || ''
        if (response.ok && contentType.includes('text/event-stream')) return
        const text = await response.text().catch(() => '')
        throw new Error(messageFromBody(text) || `模型接口请求失败（${response.status}）`)
      },
      onmessage(event) {
        const parsed = parseResponsesEvent(event.event, event.data)
        if (parsed.kind !== 'ignored') onEvent(parsed)
      },
      onclose() {
        onClose?.()
      },
      onerror(error) {
        onError?.(error)
        throw error
      },
      }
      await fetcher.eventSource(url, options)
    },

    /** 设置面板里的连通性检查：只读取 `/models`，不发送对话内容。 */
    async testConnection(baseUrl: string, apiKey: string): Promise<number> {
      const response = await fetcher(responsesEndpoint(baseUrl, 'models'), {
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      if (!response.ok) {
        const text = await response.text().catch(() => '')
        throw new Error(messageFromBody(text) || `连接失败（${response.status}）`)
      }
      const payload = (await response.json().catch(() => ({}))) as { data?: unknown[] }
      return Array.isArray(payload.data) ? payload.data.length : 0
    }
  }

  return api
}

/**
 * 包级默认实例：浏览器直连模型接口，不经过任何后台中转。
 *
 * 传输就用 `globalThis.fetch`。这里**不**走 `HOST_REQUEST_CLIENT`：
 * 那条链路是「打到我们自己的后台」的策略层（`apiBase` 拼接、租户头、401 刷新），
 * 而 `baseUrl` 是用户自己填的第三方地址，把平台令牌带过去是错的。
 * 需要在测试里替换网络时用 `createResponsesApi(fetcher)`。
 *
 * 包一层而不是直接传 `globalThis.fetch`：需要同时挂 `eventSource`，而 `fetch`
 * 是全局对象，不能就地加属性（会污染所有调用点）。
 */
const browserFetcher: ResponsesApiFetcher = Object.assign(
  (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init),
  { eventSource: fetchEventSource },
)

export const responsesApi = createResponsesApi(browserFetcher)
