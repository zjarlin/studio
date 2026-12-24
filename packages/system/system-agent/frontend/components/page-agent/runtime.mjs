const MAX_TOOL_CALLS = 500
const MAX_TOOL_BYTES = 256 * 1024
const byteLength = value => new TextEncoder().encode(value).byteLength

/** 页面键负责提示词配置，目标会话键负责当前资源与视图；后者只在本次对话内使用。 */
export function pageAgentSessionKey(pageKey, target) {
  const scoped = typeof target?.sessionKey === 'function' ? target.sessionKey() : undefined
  return scoped ? `${pageKey}\u0000${scoped}` : pageKey
}

/** 目标可以给出随视图变化的工具函数，提交时冻结为本次会话的工具清单。 */
export function pageAgentTools(target) {
  const value = typeof target?.tools === 'function' ? target.tools() : target?.tools
  return Array.isArray(value) ? value : []
}

/** 页面专属示例提示词：取当前激活目标的建议，去空去重并按上限截断。 */
export function pageAgentSuggestions(target, limit = 6) {
  const value = typeof target?.suggestions === 'function' ? target.suggestions() : target?.suggestions
  if (!Array.isArray(value)) return []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    if (seen.size >= limit) break
  }
  return [...seen]
}

/** 激活注册采用真实栈；提前卸载的条目永远不会被后一个 disposer 复活。 */
export function createRegistry(onChange = () => {}) {
  const entries = []
  return {
    current: () => entries.at(-1),
    register(value) {
      const entry = { ...value }
      entries.push(entry)
      onChange()
      return () => {
        const index = entries.indexOf(entry)
        if (index < 0) return
        entries.splice(index, 1)
        onChange()
      }
    },
  }
}

export function endpoint(baseUrl, protocol) {
  if (!['responses', 'chat-completions'].includes(protocol)) throw new Error('Invalid API protocol')
  const url = new URL(baseUrl.trim())
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid API base URL')
  }
  const base = url.href.replace(/\/+$/, '')
  return `${base}${url.pathname === '/' ? '/v1' : ''}/${protocol === 'responses' ? 'responses' : 'chat/completions'}`
}

/** SSE 分帧允许跨 UTF-8 字符、跨行和跨工具参数分片；只有完成事件允许执行工具。 */
export async function readStream(response, responses, check, onText) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let receivedBytes = 0
  let completed
  let finished = false
  const message = { role: 'assistant', content: '', tool_calls: [] }
  const consume = frame => {
    const raw = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
    if (!raw) return
    if (raw === '[DONE]') return
    const data = JSON.parse(raw)
    if (data.error || data.type === 'error' || data.type === 'response.failed' || data.type === 'response.incomplete') {
      throw new Error(data.error?.message || data.response?.error?.message || data.type || 'Stream failed')
    }
    if (responses) {
      if (data.type === 'response.output_text.delta' || data.type === 'response.refusal.delta') onText(data.delta || '')
      if (data.type === 'response.completed') { completed = data.response; finished = true }
      return
    }
    const choice = data.choices?.[0]
    const delta = choice?.delta || {}
    const text = delta.content || delta.refusal || ''
    message.content += text
    if (text) onText(text)
    for (const call of delta.tool_calls || []) {
      const index = call.index ?? 0
      if (!Number.isInteger(index) || index < 0 || index >= MAX_TOOL_CALLS) throw new Error('Tool call limit exceeded')
      const target = message.tool_calls[index] ||= { id: '', type: 'function', function: { name: '', arguments: '' } }
      if (call.id) target.id = call.id
      target.function.name += call.function?.name || ''
      target.function.arguments += call.function?.arguments || ''
      if (byteLength(target.function.arguments) > MAX_TOOL_BYTES) throw new Error('Tool arguments too large')
    }
    if (choice?.finish_reason) {
      if (!['stop', 'tool_calls'].includes(choice.finish_reason)) throw new Error(`Response ${choice.finish_reason}`)
      finished = true
    }
  }
  try {
    while (true) {
      check()
      const { done, value } = await reader.read()
      check()
      receivedBytes += value?.byteLength || 0
      if (receivedBytes > 4 * 1024 * 1024) throw new Error('Stream response too large')
      buffer += decoder.decode(value, { stream: !done })
      buffer = buffer.replace(/\r\n/g, '\n')
      let boundary
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        consume(buffer.slice(0, boundary))
        buffer = buffer.slice(boundary + 2)
      }
      if (done) { if (buffer.trim()) consume(buffer); break }
    }
    if (!finished || (responses && !completed)) throw new Error('Stream ended before completion')
    return responses ? completed : { choices: [{ message }] }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** 每次网络往返和工具执行前后都检查租约，阻断切页后的迟到调用。 */
export async function runAgent({ config, history, getInstructions, tools, signal, isCurrent, fetchImpl = fetch, maxRounds = 8, onText }) {
  const check = () => {
    if (signal.aborted || !isCurrent()) throw new DOMException('Request cancelled', 'AbortError')
  }
  endpoint(config.baseUrl, config.protocol)
  let toolCount = 0
  const responses = config.protocol === 'responses'
  const input = history.map(message => {
    const images = Array.isArray(message.images)
      ? message.images.filter(image => image && typeof image.dataUrl === 'string' && image.dataUrl.startsWith('data:image/'))
      : []
    if (message.role !== 'user' || images.length === 0) return { role: message.role, content: message.content }
    return {
      role: message.role,
      content: responses
        ? [
            { type: 'input_text', text: message.content },
            ...images.map(image => ({ type: 'input_image', image_url: image.dataUrl })),
          ]
        : [
            { type: 'text', text: message.content },
            ...images.map(image => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
          ],
    }
  })
  const declarations = tools.map(({ name, description, parameters }) => responses
    ? { type: 'function', name, description, parameters, strict: false }
    : { type: 'function', function: { name, description, parameters, strict: false } })
  for (let round = 0; round < maxRounds; round++) {
    check()
    const instructions = getInstructions()
    const body = {
      model: config.model, stream: Boolean(onText), store: false,
      ...(responses ? { instructions, input, include: ['reasoning.encrypted_content'] }
        : { messages: [{ role: 'system', content: instructions }, ...input] }),
      ...(declarations.length ? { tools: declarations } : {}),
    }
    const response = await fetchImpl(endpoint(config.baseUrl, config.protocol), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify(body), signal,
    })
    check()
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const streaming = response.headers?.get('content-type')?.includes('text/event-stream')
    const data = streaming ? await readStream(response, responses, check, onText || (() => {})) : await response.json()
    check()
    if (data.error || (responses && data.status && data.status !== 'completed')) {
      throw new Error(data.error?.message || `Response ${data.status}`)
    }
    const finishReason = data.choices?.[0]?.finish_reason
    if (!responses && finishReason && !['stop', 'tool_calls'].includes(finishReason)) throw new Error(`Response ${finishReason}`)
    const message = data.choices?.[0]?.message
    if (responses ? !Array.isArray(data.output) : !message) throw new Error('Invalid model response')
    const calls = responses ? data.output.filter(item => item.type === 'function_call') : message.tool_calls || []
    if (!Array.isArray(calls) || calls.length + toolCount > MAX_TOOL_CALLS) throw new Error('Tool call limit exceeded')
    toolCount += calls.length
    for (const call of calls) {
      const args = responses ? call?.arguments : call?.function?.arguments
      if (typeof args !== 'string' || byteLength(args) > MAX_TOOL_BYTES) throw new Error('Invalid or oversized tool arguments')
    }
    const text = responses
      ? data.output.flatMap(item => item.content || []).map(part => part.text || part.refusal || '').join('')
      : message.content || message.refusal || ''
    if (!streaming && onText && text) onText(text)
    if (!calls.length) return text
    input.push(...(responses ? data.output : [message]))
    for (const call of calls) {
      check()
      const name = responses ? call.name : call.function?.name
      const tool = tools.find(candidate => candidate.name === name)
      let result
      try {
        if (!tool) throw new Error(`Unknown tool: ${name}`)
        const args = JSON.parse(responses ? call.arguments : call.function.arguments)
        check()
        result = await tool.execute(args, signal)
        check()
      } catch (error) {
        check()
        result = { error: error instanceof Error ? error.message : String(error) }
      }
      const output = JSON.stringify(result ?? null)
      if (typeof output !== 'string' || byteLength(output) > MAX_TOOL_BYTES) throw new Error('Tool output too large')
      input.push(responses ? { type: 'function_call_output', call_id: call.call_id, output }
        : { role: 'tool', tool_call_id: call.id, content: output })
    }
  }
  throw new Error(`Tool round limit reached (${maxRounds})`)
}
