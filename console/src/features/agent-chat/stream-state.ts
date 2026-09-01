import type { AgentMessageView, AgentMessageViewPartsItem } from '@generated/openapi/models'

export interface AgentStreamEvent {
  type?: string
  message?: string
  item_id?: string
  event_id?: string
  response_id?: string
  delta?: string
  name?: string
  arguments?: string
  data_type?: string
  data?: unknown
  phase?: string
  state?: string
  label?: string
  item?: Record<string, unknown>
  response?: {
    id?: string
    usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number }
  }
}

export interface ContextUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  contextWindow: number
  contextWindowEstimated: boolean
  compactedMessages: number
}

export function projectAgentEvent(messages: AgentMessageView[], event: AgentStreamEvent, contextWindow = 128_000): AgentMessageView[] {
  if (event.type === 'agent.run' && event.response_id && event.event_id && event.label) {
    return upsertDataPart(messages, `trace-${event.response_id}`, 'data-observation', event.event_id, {
      phase: event.phase ?? 'agent',
      state: event.state ?? 'running',
      label: event.label,
    })
  }
  if (event.type === 'agent.data' && event.item_id && event.data_type) {
    return appendDataPart(messages, event.item_id, event.data_type, event.event_id ?? `${event.item_id}-${event.data_type}`, event.data ?? {})
  }
  if (event.type === 'response.output_item.added' && event.item?.id && event.item.type === 'message') {
    const withoutPlaceholders = messages.filter((message) => !(message.role === 'assistant' && message.id.startsWith('local-') && !messageText(message)))
    return ensureMessage(withoutPlaceholders, String(event.item.id), 'assistant', [{ type: 'text', text: '' }])
  }
  if (event.type === 'response.output_item.added' && event.item?.id && event.item.type === 'function_call') {
    const withoutPlaceholders = messages.filter((message) => !(message.role === 'assistant' && message.id.startsWith('local-') && !messageText(message)))
    return ensureMessage(withoutPlaceholders, String(event.item.id), 'assistant', [{
      type: 'data-function-call',
      data: {
        itemId: String(event.item.id),
        callId: String(event.item.call_id ?? ''),
        name: String(event.item.name ?? ''),
        arguments: String(event.item.arguments ?? ''),
        status: 'streaming',
      },
    }])
  }
  if (event.type === 'response.output_text.delta' && event.item_id && event.delta) {
    return updatePart(messages, event.item_id, 'text', (part) => ({ ...part, text: `${typeof part.text === 'string' ? part.text : ''}${event.delta}` }))
  }
  if (event.type === 'response.function_call_arguments.delta' && event.item_id && event.delta) {
    return updatePart(messages, event.item_id, 'data-function-call', (part) => ({
      ...part,
      data: { ...record(part.data), arguments: `${String(record(part.data).arguments ?? '')}${event.delta}` },
    }))
  }
  if (event.type === 'response.function_call_arguments.done' && event.item_id) {
    return updatePart(messages, event.item_id, 'data-function-call', (part) => ({
      ...part,
      data: { ...record(part.data), name: event.name ?? record(part.data).name, arguments: event.arguments ?? record(part.data).arguments, status: 'pending' },
    }))
  }
  if (event.type === 'response.completed' || event.type === 'response.incomplete' || event.type === 'response.failed') {
    const usage = event.response?.usage
    if (usage) {
      const target = [...messages].reverse().find((message) => message.role === 'assistant')
      if (target) return appendPart(messages, target.id, { type: 'data-context', data: {
        inputTokens: usage.input_tokens ?? 0,
        outputTokens: usage.output_tokens ?? 0,
        totalTokens: usage.total_tokens ?? 0,
        contextWindow,
        contextWindowEstimated: true,
        compactedMessages: 0,
      } })
    }
  }
  return messages
}

export function messageText(message: AgentMessageView): string {
  return (message.parts ?? []).map((part) => {
    const value = record(part)
    if (typeof value.text === 'string') return value.text
    const data = record(value.data)
    return typeof data.text === 'string' ? data.text : ''
  }).join('')
}

export function partValue(part: AgentMessageViewPartsItem): Record<string, unknown> {
  return record(part)
}

function ensureMessage(messages: AgentMessageView[], id: string, role: string, parts: AgentMessageViewPartsItem[]): AgentMessageView[] {
  return messages.some((message) => message.id === id) ? messages : [...messages, { id, role, parts }]
}

function appendDataPart(messages: AgentMessageView[], messageId: string, type: string, id: string, data: unknown): AgentMessageView[] {
  const current = messages.find((message) => message.id === messageId)
  if (!current) return [...messages, { id: messageId, role: 'assistant', parts: [{ type, id, data } as AgentMessageViewPartsItem] }]
  return appendPart(messages, messageId, { type, id, data } as AgentMessageViewPartsItem)
}

function upsertDataPart(messages: AgentMessageView[], messageId: string, type: string, id: string, data: unknown): AgentMessageView[] {
  const current = messages.find((message) => message.id === messageId)
  if (!current) return [...messages, { id: messageId, role: 'assistant', parts: [{ type, id, data } as AgentMessageViewPartsItem] }]
  const index = (current.parts ?? []).findIndex((part) => {
    const value = partValue(part)
    return value.type === type && value.id === id
  })
  if (index < 0) return appendPart(messages, messageId, { type, id, data } as AgentMessageViewPartsItem)
  return messages.map((message) => message.id === messageId
    ? { ...message, parts: (message.parts ?? []).map((part, partIndex) => partIndex === index ? { type, id, data } as AgentMessageViewPartsItem : part) }
    : message)
}

function appendPart(messages: AgentMessageView[], messageId: string, part: AgentMessageViewPartsItem): AgentMessageView[] {
  return messages.map((message) => message.id === messageId ? { ...message, parts: [...(message.parts ?? []), part] } : message)
}

function updatePart(messages: AgentMessageView[], messageId: string, type: string, update: (part: Record<string, unknown>) => AgentMessageViewPartsItem): AgentMessageView[] {
  return messages.map((message) => {
    if (message.id !== messageId) return message
    const parts = [...(message.parts ?? [])]
    const index = parts.findIndex((part) => {
      const value = partValue(part)
      if (value.type !== type) return false
      if (type !== 'data-function-call') return true
      return String(record(value.data).itemId ?? messageId) === messageId
    })
    if (index < 0) return { ...message, parts: [...parts, update({ type })] }
    parts[index] = update(partValue(parts[index]!))
    return { ...message, parts }
  })
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {}
}
