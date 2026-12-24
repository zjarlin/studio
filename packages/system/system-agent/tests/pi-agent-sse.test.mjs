import test from 'node:test'
import assert from 'node:assert/strict'
import { piChatSseResponse } from '../backend/service/pi-agent-sse.ts'

const request = { runId: 'r1', pageKey: 'p', messages: [{ role: 'user', content: 'hi' }], tools: [] }

async function textOf(response) {
  return await response.text()
}

test('Pi SSE 按事件写出 text / tool_call / done 并收流', async () => {
  const fake = {
    cancelled: [],
    async start(_key, _request, sink) {
      sink.text('你')
      sink.thinking('想想')
      sink.toolStarted({ id: 'c1', name: 't', args: { a: 1 } })
      sink.toolFinished({ id: 'c1', name: 't', isError: false, durationMs: 12 })
      sink.toolCall({ id: 'c1', name: 't', arguments: {} })
      sink.text('好')
      sink.done('你好')
    },
    cancel(key, runId) { this.cancelled.push([key, runId]) },
  }
  const response = piChatSseResponse(fake, 'tenant:1', request, new AbortController().signal)
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  const body = await textOf(response)
  assert.match(body, /event: text\ndata: \{"text":"你"\}/)
  assert.match(body, /event: thinking\ndata: \{"text":"想想"\}/)
  assert.match(body, /event: tool_started\ndata: \{"id":"c1","name":"t","args":\{"a":1\}\}/)
  assert.match(body, /event: tool_finished\ndata: \{"id":"c1","name":"t","isError":false,"durationMs":12\}/)
  assert.match(body, /event: tool_call\ndata: \{"id":"c1","name":"t","arguments":\{\}\}/)
  assert.match(body, /event: done\ndata: \{"text":"你好"\}/)
  assert.deepEqual(fake.cancelled, [])
})

test('连接断开取消 Pi 会话，start 抛错走 error 事件', async () => {
  const fake = {
    cancelled: [],
    async start() { throw new Error('没有模型设置') },
    cancel(key, runId) { this.cancelled.push([key, runId]) },
  }
  const response = piChatSseResponse(fake, 'k', request, new AbortController().signal)
  const body = await textOf(response)
  assert.match(body, /event: error\ndata: \{"message":"没有模型设置"\}/)

  const controller = new AbortController()
  const hanging = {
    cancelled: [],
    async start(_key, _request, _sink, signal) {
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    },
    cancel(key, runId) { this.cancelled.push([key, runId]) },
  }
  const streamResponse = piChatSseResponse(hanging, 'k', request, controller.signal)
  const reader = streamResponse.body.getReader()
  controller.abort()
  await reader.closed.catch(() => {})
  assert.deepEqual(hanging.cancelled, [['k', 'r1']])
})
