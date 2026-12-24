import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRegistry, endpoint, pageAgentSessionKey, pageAgentSuggestions, pageAgentTools, runAgent } from '../frontend/components/page-agent/runtime.mjs'

const response = payload => ({ ok: true, json: async () => payload })
const options = protocol => ({ config: { baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model', protocol }, history: [{ role: 'user', content: 'change' }], getInstructions: () => 'current page', tools: [], signal: new AbortController().signal, isCurrent: () => true })

test('stack removal does not resurrect already unmounted registrations', () => {
  const registry = createRegistry()
  const removeA = registry.register({ id: 'same', tools: ['old'] })
  const removeB = registry.register({ id: 'same', tools: ['new'] })
  removeA()
  assert.deepEqual(registry.current().tools, ['new'])
  removeB()
  removeA()
  assert.equal(registry.current(), undefined)
})

test('sessionKey isolates a target resource and mode from the prompt page key', () => {
  assert.equal(pageAgentSessionKey('/scada', { sessionKey: () => 'p1:screen-a:2d' }), '/scada\u0000p1:screen-a:2d')
  assert.notEqual(pageAgentSessionKey('/scada', { sessionKey: () => 'p1:screen-a:2d' }), pageAgentSessionKey('/scada', { sessionKey: () => 'p1:screen-a:3d' }))
  assert.equal(pageAgentSessionKey('/scada', {}), '/scada')
})

test('dynamic tool lists are frozen from the current view without mutating the registration', () => {
  let mode = '2d'
  const target = { tools: () => [{ name: mode === '2d' ? 'read_drawing' : 'read_3d_scene' }] }
  assert.deepEqual(pageAgentTools(target).map(tool => tool.name), ['read_drawing'])
  mode = '3d'
  assert.deepEqual(pageAgentTools(target).map(tool => tool.name), ['read_3d_scene'])
  assert.deepEqual(pageAgentTools({ tools: [{ name: 'fixed' }] }).map(tool => tool.name), ['fixed'])
})

test('base URL preserves gateway prefix and rejects embedded credentials', () => {
  assert.equal(endpoint('https://example.test', 'responses'), 'https://example.test/v1/responses')
  assert.equal(endpoint('https://example.test/gateway/v1/', 'chat-completions'), 'https://example.test/gateway/v1/chat/completions')
  assert.throws(() => endpoint('https://secret@example.test', 'responses'))
})

for (const protocol of ['responses', 'chat-completions']) {
  test(`${protocol}: executes tool, returns matching call result, refreshes instructions`, async () => {
    const requests = []
    let count = 0
    let context = 'before'
    const tool = { name: 'rename', description: 'rename', parameters: { type: 'object' }, execute: args => { assert.deepEqual(args, { name: 'after' }); count++; context = 'after'; return { changed: true } } }
    const toolReply = protocol === 'responses'
      ? { status: 'completed', output: [{ type: 'reasoning', id: 'r', summary: [], encrypted_content: 'opaque' }, { type: 'function_call', call_id: 'c1', name: 'rename', arguments: '{"name":"after"}' }] }
      : { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'rename', arguments: '{"name":"after"}' } }] } }] }
    const finalReply = protocol === 'responses'
      ? { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done' }] }] }
      : { choices: [{ message: { role: 'assistant', content: 'done' } }] }
    const result = await runAgent({ ...options(protocol), tools: [tool], getInstructions: () => context, fetchImpl: async (_url, request) => { requests.push(JSON.parse(request.body)); return response(requests.length === 1 ? toolReply : finalReply) } })
    assert.equal(result, 'done')
    assert.equal(count, 1)
    const second = requests[1]
    assert.equal(second.store, false)
    if (protocol === 'responses') {
      assert.equal(second.instructions, 'after')
      assert.deepEqual(second.input.at(-1), { type: 'function_call_output', call_id: 'c1', output: '{"changed":true}' })
      assert.equal(second.input[1].encrypted_content, 'opaque')
    } else {
      assert.equal(second.messages[0].content, 'after')
      assert.deepEqual(second.messages.at(-1), { role: 'tool', tool_call_id: 'c1', content: '{"changed":true}' })
    }
  })
}

test('route change during network response blocks stale tool execution', async () => {
  let current = true
  let executed = false
  await assert.rejects(runAgent({ ...options('responses'), isCurrent: () => current,
    tools: [{ name: 'mutate', execute: () => { executed = true } }],
    fetchImpl: async () => { current = false; return response({ output: [{ type: 'function_call', call_id: 'c', name: 'mutate', arguments: '{}' }] }) },
  }), { name: 'AbortError' })
  assert.equal(executed, false)
})

test('cancellation after first tool prevents subsequent side effects', async () => {
  const abort = new AbortController()
  let count = 0
  await assert.rejects(runAgent({ ...options('responses'), signal: abort.signal,
    tools: [{ name: 'mutate', execute: () => { count++; abort.abort() } }],
    fetchImpl: async () => response({ output: ['a', 'b'].map(call_id => ({ type: 'function_call', call_id, name: 'mutate', arguments: '{}' })) }),
  }), { name: 'AbortError' })
  assert.equal(count, 1)
})

test('unknown tool becomes a model-visible error without executing arbitrary code', async () => {
  let round = 0
  await runAgent({ ...options('responses'), fetchImpl: async (_url, request) => {
    if (round++ === 0) return response({ output: [{ type: 'function_call', call_id: 'c', name: 'eval', arguments: '{}' }] })
    assert.match(JSON.parse(request.body).input.at(-1).output, /Unknown tool: eval/)
    return response({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'no tool' }] }] })
  } })
})

test('incomplete replies and bounded tool loops surface failures', async () => {
  await assert.rejects(runAgent({ ...options('responses'), fetchImpl: async () => response({ status: 'incomplete', output: [] }) }), /incomplete/)
  let calls = 0
  await assert.rejects(runAgent({ ...options('responses'), maxRounds: 2, fetchImpl: async () => { calls++; return response({ output: [{ type: 'function_call', call_id: `c${calls}`, name: 'missing', arguments: '{}' }] }) } }), /limit/)
  assert.equal(calls, 2)
})

for (const protocol of ['responses', 'chat-completions']) {
  test(`${protocol}: fragmented SSE streams text and waits for complete tool arguments`, async () => {
    let requestCount = 0
    let executed = 0
    const texts = []
    const frames = protocol === 'responses' ? [
      { type: 'response.output_text.delta', delta: '你好' },
      { type: 'response.function_call_arguments.delta', delta: '{"value":' },
      { type: 'response.completed', response: { status: 'completed', output: [{ type: 'function_call', call_id: 'c', name: 'change', arguments: '{"value":2}' }] } },
    ] : [
      { choices: [{ delta: { content: '你好', tool_calls: [{ index: 0, id: 'c', function: { name: 'change', arguments: '{"value":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '2}' } }] }, finish_reason: 'tool_calls' }] },
    ]
    const final = protocol === 'responses' ? [
      { type: 'response.output_text.delta', delta: '完成' },
      { type: 'response.completed', response: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }] } },
    ] : [{ choices: [{ delta: { content: '完成' }, finish_reason: 'stop' }] }]
    const result = await runAgent({ ...options(protocol), onText: text => texts.push(text),
      tools: [{ name: 'change', execute: args => { assert.deepEqual(args, { value: 2 }); executed++; return 'ok' } }],
      fetchImpl: async (_url, request) => {
        assert.equal(JSON.parse(request.body).stream, true)
        const events = requestCount++ === 0 ? frames : final
        const bytes = new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''))
        return new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close() } }), { headers: { 'content-type': 'text/event-stream' } })
      },
    })
    assert.equal(result, '完成')
    assert.equal(executed, 1)
    assert.deepEqual(texts, ['你好', '完成'])
  })
}

test('truncated SSE never executes partial function arguments', async () => {
  await assert.rejects(runAgent({ ...options('responses'), onText: () => {}, fetchImpl: async () => new Response('data: {"type":"response.function_call_arguments.delta","delta":"{"}\n\n', { headers: { 'content-type': 'text/event-stream' } }) }), /before completion/)
})


test('invalid protocol fails before network access', async () => {
  await assert.rejects(runAgent({ ...options('unexpected'), fetchImpl: async () => { throw new Error('network called') } }), /Invalid API protocol/)
})

for (const finish_reason of ['length', 'content_filter']) {
  test(`nonstream ${finish_reason} never executes tools`, async () => {
    let executed = false
    await assert.rejects(runAgent({ ...options('chat-completions'),
      tools: [{ name: 'mutate', execute: () => { executed = true } }],
      fetchImpl: async () => response({ choices: [{ finish_reason, message: { tool_calls: [{ id: 'c', function: { name: 'mutate', arguments: '{}' } }] } }] }),
    }), /Response/)
    assert.equal(executed, false)
  })
}

test('DONE without a finish reason cannot execute partial tools', async () => {
  let executed = false
  const chunk = { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'mutate', arguments: '{}' } }] } }] }
  await assert.rejects(runAgent({ ...options('chat-completions'),
    tools: [{ name: 'mutate', execute: () => { executed = true } }],
    fetchImpl: async () => new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } }),
  }), /before completion/)
  assert.equal(executed, false)
})

test('tool count limit rejects the entire batch before side effects', async () => {
  let executed = false
  await assert.rejects(runAgent({ ...options('responses'),
    tools: [{ name: 'mutate', execute: () => { executed = true } }],
    fetchImpl: async () => response({ output: Array.from({ length: 501 }, (_, i) => ({ type: 'function_call', call_id: String(i), name: 'mutate', arguments: '{}' })) }),
  }), /Tool call limit/)
  assert.equal(executed, false)
})

test('oversized tool results never reach the model', async () => {
  let requests = 0
  await assert.rejects(runAgent({ ...options('responses'),
    tools: [{ name: 'read', execute: () => 'x'.repeat(256 * 1024) }],
    fetchImpl: async () => { requests++; return response({ output: [{ type: 'function_call', call_id: 'c', name: 'read', arguments: '{}' }] }) },
  }), /Tool output too large/)
  assert.equal(requests, 1)
})

test('responses 与 chat-completions 都把用户图片转换成协议的视觉输入', async () => {
  const image = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }
  for (const protocol of ['responses', 'chat-completions']) {
    let body
    const result = await runAgent({
      ...options(protocol),
      history: [{ role: 'user', content: '看看截图', images: [image] }],
      fetchImpl: async (_url, request) => {
        body = JSON.parse(request.body)
        return response(protocol === 'responses'
          ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '看到了' }] }] }
          : { choices: [{ message: { role: 'assistant', content: '看到了' } }] })
      },
    })
    assert.equal(result, '看到了')
    if (protocol === 'responses') {
      assert.deepEqual(body.input[0].content, [
        { type: 'input_text', text: '看看截图' },
        { type: 'input_image', image_url: image.dataUrl },
      ])
    } else {
      assert.deepEqual(body.messages[1].content, [
        { type: 'text', text: '看看截图' },
        { type: 'image_url', image_url: { url: image.dataUrl } },
      ])
    }
  }
})

test('示例提示词取自当前注册目标，去空去重并限条数', () => {
  const registry = createRegistry()
  assert.deepEqual(pageAgentSuggestions(registry.current()), [])
  const remove = registry.register({ id: 'page-a', tools: [], suggestions: () => [' 加一个变量 ', '', '加一个变量', 42] })
  assert.deepEqual(pageAgentSuggestions(registry.current()), ['加一个变量'])
  const removeNext = registry.register({ id: 'page-b', tools: [], suggestions: Array.from({ length: 9 }, (_, index) => `示例 ${index}`) })
  assert.equal(pageAgentSuggestions(registry.current()).length, 6)
  assert.deepEqual(pageAgentSuggestions(registry.current(), 2), ['示例 0', '示例 1'])
  removeNext()
  assert.deepEqual(pageAgentSuggestions(registry.current()), ['加一个变量'])
  remove()
  assert.deepEqual(pageAgentSuggestions(registry.current()), [])
})
