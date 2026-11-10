export interface ResponsesMessage {
  role: 'user' | 'assistant'
  content: string | Array<Record<string, unknown>>
}

export interface ResponsesBody {
  model: string
  input: ResponsesMessage[]
  stream: true
  reasoning?: { effort: string }
  instructions?: string
}

export const DEFAULT_RESPONSES_BASE_URL: string
export function normalizeResponsesBaseUrl(baseUrl?: string): string
export function responsesEndpoint(baseUrl: string | undefined, path: string): string
export function responsesInputFromMessages(messages: Array<Record<string, any>>): ResponsesMessage[]
export function buildResponsesBody(options: {
  model: string
  input: ResponsesMessage[]
  thinkingIntensity?: string
  instructions?: string
}): ResponsesBody
export type ResponsesEventKind =
  | 'delta'
  | 'done'
  | 'error'
  | 'tool_started'
  | 'tool_result'
  | 'ignored'
export interface ResponsesEvent {
  kind: ResponsesEventKind
  text?: string
  message?: string
  name?: string
  responseId?: string
}
export function parseResponsesEvent(eventName: string | undefined, raw: string): ResponsesEvent
