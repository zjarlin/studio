import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAgentModels, loadAgentSettings, loadPagePrompt, runPiAgent, saveAgentSettings, savePagePrompt } from '../frontend/components/page-agent/pi-transport.mjs'

function streamOf(frames) {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(`event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`))
      controller.close()
    },
  })
}

test('Pi 通道发送页面提示词与工具描述，执行工具并回传结果', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (String(url).endsWith('/agent/pi/chat')) {
      return new Response(streamOf([
        { event: 'text', data: { text: '先读取页面。' } },
        { event: 'tool_call', data: { id: 'call-1', name: 'inspect', arguments: { key: 'a' } } },
        { event: 'text', data: { text: '已读取。' } },
        { event: 'done', data: { text: '先读取页面。已读取。' } },
      ]), { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }
    return Response.json({ ok: true })
  }
  const text = []
  const toolCalls = []
  const result = await runPiAgent({
    apiBase: '/admin-api',
    runId: 'run-1',
    pageKey: 'notice',
    model: 'demo-model',
    prompt: '你是公告管理页面助手',
    context: { page: 'notice' },
    messages: [{ role: 'user', content: '看看公告' }],
    tools: [{ name: 'inspect', description: '读取页面', parameters: { type: 'object' }, execute: () => 'ignored' }],
    onText: (delta) => text.push(delta),
    onToolCall: async (call) => { toolCalls.push(call); return { ok: true } },
    fetchImpl,
  })
  assert.equal(result, '先读取页面。已读取。')
  assert.deepEqual(text, ['先读取页面。', '已读取。'])
  assert.deepEqual(toolCalls, [{ id: 'call-1', name: 'inspect', arguments: { key: 'a' } }])
  assert.equal(calls[0].url, '/admin-api/agent/pi/chat')
  const request = JSON.parse(calls[0].init.body)
  assert.equal(request.pageKey, 'notice')
  assert.equal(request.prompt, '你是公告管理页面助手')
  assert.deepEqual(request.tools, [{ name: 'inspect', description: '读取页面', parameters: { type: 'object' } }])
  assert.equal(calls[1].url, '/admin-api/agent/pi/tool-result')
  const toolResult = JSON.parse(calls[1].init.body)
  assert.deepEqual(toolResult, { runId: 'run-1', callId: 'call-1', result: { ok: true } })
})

test('Pi 通道把思考增量与工具起止事件交给页面展示', async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/agent/pi/chat')) {
      return new Response(streamOf([
        { event: 'thinking', data: { text: '先看' } },
        { event: 'tool_started', data: { id: 'c1', name: 'inspect', args: { key: 'a' } } },
        { event: 'tool_finished', data: { id: 'c1', name: 'inspect', isError: false, durationMs: 18 } },
        { event: 'text', data: { text: '完成' } },
        { event: 'done', data: { text: '完成' } },
      ]), { status: 200 })
    }
    return Response.json({ ok: true })
  }
  const thinking = []
  const started = []
  const finished = []
  await runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', model: 'm', prompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [],
    onToolCall: () => {}, fetchImpl,
    onThinking: (delta) => thinking.push(delta),
    onToolStarted: (activity) => started.push(activity),
    onToolFinished: (activity) => finished.push(activity),
  })
  assert.deepEqual(thinking, ['先看'])
  assert.deepEqual(started, [{ id: 'c1', name: 'inspect', args: { key: 'a' } }])
  assert.deepEqual(finished, [{ id: 'c1', name: 'inspect', isError: false, durationMs: 18 }])
})

test('工具错误与 SSE error 事件分别回传/抛出', async () => {
  const posted = []
  const fetchImpl = async (url, init) => {
    if (String(url).endsWith('/agent/pi/chat')) {
      return new Response(streamOf([
        { event: 'tool_call', data: { id: 'c1', name: 'bad', arguments: {} } },
        { event: 'error', data: { message: '模型失败' } },
      ]), { status: 200 })
    }
    posted.push(JSON.parse(init.body))
    return Response.json({ ok: true })
  }
  await assert.rejects(() => runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', model: 'm', prompt: '', context: undefined,
    messages: [{ role: 'user', content: 'hi' }], tools: [],
    onToolCall: () => { throw new Error('工具不可用') },
    fetchImpl,
  }), /模型失败/)
  assert.deepEqual(posted, [{ runId: 'r', callId: 'c1', error: '工具不可用' }])
})

test('页面提示词为空时不提交可选字段，避免后端把空字符串判为校验失败', async () => {
  let requestBody
  const fetchImpl = async (url, init) => {
    if (String(url).endsWith('/agent/pi/chat')) {
      requestBody = JSON.parse(init.body)
      return new Response(streamOf([{ event: 'done', data: { text: 'OK' } }]), { status: 200 })
    }
    return Response.json({ ok: true })
  }
  await runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', prompt: '   ',
    messages: [{ role: 'user', content: 'hi' }], tools: [],
    onToolCall: () => {}, fetchImpl,
  })
  assert.equal(Object.hasOwn(requestBody, 'prompt'), false)
})

test('没有 done 就断开视为失败，HTTP 错误读取响应文案', async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith('/agent/pi/chat')) {
      return new Response(streamOf([{ event: 'text', data: { text: '半截' } }]), { status: 200 })
    }
    return Response.json({})
  }
  await assert.rejects(() => runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', model: 'm', prompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [], onToolCall: () => {}, fetchImpl,
  }), /在完成前断开/)
  await assert.rejects(() => runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', model: 'm', prompt: '', messages: [{ role: 'user', content: 'hi' }], tools: [], onToolCall: () => {},
    fetchImpl: async () => Response.json({ message: '请先保存设置' }, { status: 400 }),
  }), /请先保存设置/)
})

test('页面级提示词加载/保存走 /agent/page-prompt，模型为空时不提交', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if ((init?.method ?? 'GET') === 'GET') return Response.json({ pageKey: 'notice', prompt: '旧提示词', modelCode: 'm1' })
    return Response.json({ pageKey: 'notice', prompt: '新提示词', modelCode: 'm1' })
  }
  const loaded = await loadPagePrompt({ apiBase: '/admin-api', pageKey: 'notice', headers: { Authorization: 'Bearer t' }, fetchImpl })
  assert.equal(loaded.prompt, '旧提示词')
  assert.equal(calls[0].url, '/admin-api/agent/page-prompt?pageKey=notice')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer t')
  const saved = await savePagePrompt({ apiBase: '/admin-api', pageKey: 'notice', prompt: '新提示词', modelCode: '', fetchImpl })
  assert.equal(saved.prompt, '新提示词')
  assert.equal(calls[1].init.method, 'PUT')
  assert.deepEqual(JSON.parse(calls[1].init.body), { pageKey: 'notice', prompt: '新提示词' })
})

test('Pi 通道原样提交附件，并保留空文本的附件消息', async () => {
  let requestBody
  const attachments = [{
    id: 'file-1', name: 'machine.glb', mimeType: 'model/gltf-binary', size: 42, kind: 'file',
    fileId: '9', url: '/infra/file/content/9', summary: '{"meshes":2}',
  }]
  await runPiAgent({
    apiBase: '', runId: 'r', pageKey: 'p', prompt: '', context: undefined,
    messages: [{ role: 'user', content: '', attachments }], tools: [], onToolCall: () => {},
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body)
      return new Response(streamOf([{ event: 'done', data: { text: 'OK' } }]), { status: 200 })
    },
  })
  assert.deepEqual(requestBody.messages, [{ role: 'user', content: '', attachments }])
})


test('页面助手运行时设置读取与保存走 /agent/settings，已保存的 Key 留空时不重发', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (String(url).endsWith('/agent/models')) return Response.json([{ id: 'model-a' }])
    return Response.json((init?.method ?? 'GET') === 'GET'
      ? { baseUrl: 'https://runtime.example', apiKeyConfigured: true, apiKeyMasked: '••••1234' }
      : { baseUrl: 'https://runtime.example/v2', apiKeyConfigured: true, apiKeyMasked: '••••1234' })
  }
  const loaded = await loadAgentSettings({
    apiBase: '/admin-api', headers: { Authorization: 'Bearer token' }, fetchImpl,
  })
  assert.equal(loaded.baseUrl, 'https://runtime.example')
  assert.equal(loaded.apiKeyConfigured, true)
  const models = await loadAgentModels({ apiBase: '/admin-api', headers: {}, fetchImpl })
  assert.deepEqual(models, [{ id: 'model-a' }])
  await saveAgentSettings({ apiBase: '/admin-api', baseUrl: 'https://runtime.example/v2', apiKey: '', fetchImpl })
  assert.equal(calls[0].url, '/admin-api/agent/settings')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token')
  assert.equal(calls[1].url, '/admin-api/agent/models')
  assert.equal(calls[2].init.method, 'PUT')
  assert.deepEqual(JSON.parse(calls[2].init.body), { baseUrl: 'https://runtime.example/v2' })
})
