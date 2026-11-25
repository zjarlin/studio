import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildResponsesBody,
  normalizeResponsesBaseUrl,
  parseResponsesEvent,
  responsesEndpoint,
  responsesInputFromMessages,
} from '../frontend/components/ai-agent-chat/responses.mjs'

test('normalizeResponsesBaseUrl only appends /v1 to a bare host', () => {
  assert.equal(normalizeResponsesBaseUrl('https://api.openai.com'), 'https://api.openai.com/v1')
  assert.equal(normalizeResponsesBaseUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1')
  assert.equal(
    normalizeResponsesBaseUrl('https://gateway.example.com/openai/v1'),
    'https://gateway.example.com/openai/v1',
  )
  assert.equal(normalizeResponsesBaseUrl(''), '')
  assert.equal(responsesEndpoint('https://api.openai.com', 'responses'), 'https://api.openai.com/v1/responses')
})

test('responsesInputFromMessages keeps real turns and inlines attachments', () => {
  const input = responsesInputFromMessages([
    { role: 'assistant', content: '您好！', localOnly: true, toolEvents: [] },
    { role: 'user', content: '看下这个', toolEvents: [], attachments: [
      { name: 'a.csv', size: 3, textContent: 'x,y' },
      { name: 'b.png', size: 3, dataUrl: 'data:image/png;base64,AAA' },
    ] },
    { role: 'assistant', content: '好的', toolEvents: [] },
  ])
  assert.equal(input.length, 2)
  assert.equal(input[0].role, 'user')
  assert.equal(input[0].content[0].type, 'input_text')
  assert.match(input[0].content[0].text, /\[附件：a\.csv\]/)
  assert.equal(input[0].content[1].type, 'input_image')
  assert.deepEqual(input[1], { role: 'assistant', content: '好的' })
})

test('buildResponsesBody maps explicit thinking levels to reasoning.effort', () => {
  const base = { model: 'gpt-5', input: [{ role: 'user', content: 'hi' }] }
  assert.deepEqual(buildResponsesBody({ ...base, thinkingIntensity: 'off' }), {
    model: 'gpt-5',
    input: base.input,
    stream: true,
  })
  assert.doesNotMatch(JSON.stringify(buildResponsesBody({ ...base, thinkingIntensity: 'auto' })), /reasoning/)
  assert.deepEqual(buildResponsesBody({ ...base, thinkingIntensity: 'medium' }).reasoning, {
    effort: 'medium',
  })
})

test('parseResponsesEvent normalizes text, completion, errors and tool calls', () => {
  assert.deepEqual(
    parseResponsesEvent('response.output_text.delta', JSON.stringify({ delta: '你好' })),
    { kind: 'delta', text: '你好' },
  )
  assert.equal(
    parseResponsesEvent('response.completed', JSON.stringify({ response: { id: 'resp_1' } })).kind,
    'done',
  )
  assert.deepEqual(
    parseResponsesEvent('response.failed', JSON.stringify({ error: { message: '额度不足' } })),
    { kind: 'error', message: '额度不足' },
  )
  assert.equal(
    parseResponsesEvent(
      'response.output_item.added',
      JSON.stringify({ item: { type: 'function_call', name: 'search' } }),
    ).kind,
    'tool_started',
  )
  assert.equal(
    parseResponsesEvent(
      'response.output_item.done',
      JSON.stringify({ item: { type: 'function_call', name: 'search' } }),
    ).kind,
    'tool_result',
  )
  assert.equal(parseResponsesEvent('unknown', '{}').kind, 'ignored')
  assert.equal(parseResponsesEvent('unknown', 'not-json').kind, 'ignored')
})
