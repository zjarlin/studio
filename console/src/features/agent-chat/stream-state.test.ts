import { describe, expect, it } from 'vitest'

import type { AgentMessageView } from '@generated/openapi/models'

import { messageText, projectAgentEvent } from './stream-state'

describe('Agent stream projection', () => {
  it('keeps trace updates in one observation message', () => {
    const first = projectAgentEvent([], {
      type: 'agent.run', response_id: 'resp-1', event_id: 'run-1', phase: 'model', state: 'running', label: '正在请求模型',
    })
    const second = projectAgentEvent(first, {
      type: 'agent.run', response_id: 'resp-1', event_id: 'run-1', phase: 'model', state: 'completed', label: '模型已响应',
    })

    expect(second).toHaveLength(1)
    expect(second[0]?.parts).toEqual([{ type: 'data-observation', id: 'run-1', data: { phase: 'model', state: 'completed', label: '模型已响应' } }])
  })

  it('projects text deltas and function approval state', () => {
    let messages: AgentMessageView[] = [{ id: 'local-assistant-1', role: 'assistant', parts: [{ type: 'text', text: '' }] }]
    messages = projectAgentEvent(messages, { type: 'response.output_item.added', item: { id: 'msg-1', type: 'message' } })
    messages = projectAgentEvent(messages, { type: 'response.output_text.delta', item_id: 'msg-1', delta: '你好' })
    expect(messages.some((message) => message.id === 'local-assistant-1')).toBe(false)
    expect(messageText(messages.find((message) => message.id === 'msg-1')!)).toBe('你好')

    messages = projectAgentEvent(messages, { type: 'response.output_item.added', item: { id: 'call-1', type: 'function_call', call_id: 'call-id', name: 'lookup' } })
    messages = projectAgentEvent(messages, { type: 'response.function_call_arguments.delta', item_id: 'call-1', delta: '{"id":1}' })
    messages = projectAgentEvent(messages, { type: 'response.function_call_arguments.done', item_id: 'call-1', name: 'lookup', arguments: '{"id":1}' })

    const call = messages.find((message) => message.id === 'call-1')?.parts?.[0] as Record<string, any>
    expect(call.data).toMatchObject({ callId: 'call-id', name: 'lookup', arguments: '{"id":1}', status: 'pending' })
  })

  it('records usage for failed responses as well as completed responses', () => {
    const messages = projectAgentEvent(
      [{ id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: '' }] }],
      { type: 'response.failed', response: { usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 } } },
      100,
    )

    expect(messages[0]?.parts?.at(-1)).toMatchObject({ type: 'data-context', data: { inputTokens: 3, totalTokens: 4, contextWindow: 100 } })
  })
})
