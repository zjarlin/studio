/**
 * PageAgent 的 Pi 通道：向底座 `/agent/pi/chat` 发 SSE 请求，浏览器工具通过
 * `/agent/pi/tool-result` 回传。浏览器不接触模型密钥，Pi 会话在宿主后端运行。
 */
export function piEndpoints(apiBase = '') {
  const base = String(apiBase ?? '').replace(/\/+$/, '')
  return {
    chat: `${base}/agent/pi/chat`,
    toolResult: `${base}/agent/pi/tool-result`,
  }
}

/** 读取运行时保存的 OpenAI 兼容服务地址与密钥状态。 */
export async function loadAgentSettings(options) {
  const headers = { ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(`${String(options.apiBase ?? '').replace(/\/+$/, '')}/agent/settings`, {
    headers,
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
  return await response.json()
}

/** 保存运行时服务地址；API Key 留空表示保留已加密保存的旧值。 */
export async function saveAgentSettings(options) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(`${String(options.apiBase ?? '').replace(/\/+$/, '')}/agent/settings`, {
    method: 'PUT',
    headers,
    credentials: 'same-origin',
    ...(options.signal ? { signal: options.signal } : {}),
    body: JSON.stringify({
      baseUrl: options.baseUrl,
      ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
    }),
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
  return await response.json()
}

/** 读取当前运行时服务地址下的模型目录。 */
export async function loadAgentModels(options) {
  const headers = { ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(`${String(options.apiBase ?? '').replace(/\/+$/, '')}/agent/models`, {
    headers,
    credentials: 'same-origin',
    ...(options.signal ? { signal: options.signal } : {}),
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
  return await response.json()
}

export function pagePromptEndpoint(apiBase = '') {
  return `${String(apiBase ?? '').replace(/\/+$/, '')}/agent/page-prompt`
}

/** 读取页面级助手提示词；没有保存过时返回空提示词。 */
export async function loadPagePrompt(options) {
  const headers = { ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const url = `${pagePromptEndpoint(options.apiBase)}?pageKey=${encodeURIComponent(options.pageKey)}`
  const response = await fetchImpl(url, { headers, credentials: 'same-origin' })
  if (!response.ok) throw new Error(await errorTextOf(response))
  return await response.json()
}

/** 保存页面级助手提示词与可选模型标识。 */
export async function savePagePrompt(options) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(pagePromptEndpoint(options.apiBase), {
    method: 'PUT',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify({
      pageKey: options.pageKey,
      prompt: options.prompt ?? '',
      ...(options.modelCode ? { modelCode: options.modelCode } : {}),
    }),
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
  return await response.json()
}

export function newRunId() {
  return globalThis.crypto?.randomUUID?.() ?? `run-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * @param {object} options
 * @param {string} options.apiBase 宿主 API 前缀（如 /admin-api）
 * @param {string} options.pageKey 当前页面标识
 * @param {string} options.model 模型标识
 * @param {string} [options.agentCode] 已有智能体定义 code
 * @param {string} options.prompt 页面提示词
 * @param {unknown} options.context 页面上下文
 * @param {{role:string, content:string, attachments?:object[]}[]} options.messages 含当前用户消息与附件引用的历史
 * @param {{name:string, description:string, parameters:object}[]} options.tools 白名单工具描述
 * @param {(call:{id:string,name:string,arguments:unknown}, signal:AbortSignal) => unknown|Promise<unknown>} options.onToolCall
 * @param {(delta:string)=>void} [options.onText]
 * @param {(delta:string)=>void} [options.onThinking] 模型思考增量（折叠展示用）
 * @param {(activity:{id:string,name:string,args?:unknown,parentId?:string})=>void} [options.onToolStarted]
 * @param {(activity:{id:string,name:string,isError:boolean,durationMs?:number,error?:string,parentId?:string})=>void} [options.onToolFinished]
 * @param {AbortSignal} [options.signal]
 * @param {Record<string,string>} [options.headers]
 * @param {typeof fetch} [options.fetchImpl]
 */
export async function runPiAgent(options) {
  const { chat, toolResult } = piEndpoints(options.apiBase)
  const runId = options.runId ?? newRunId()
  const headers = { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
  const fetchImpl = options.fetchImpl ?? fetch
  const toolDescriptors = (options.tools ?? []).map(({ name, description, parameters }) => ({ name, description, parameters }))
  const response = await fetchImpl(chat, {
    method: 'POST',
    headers: { ...headers, Accept: 'text/event-stream' },
    body: JSON.stringify({
      runId,
      pageKey: options.pageKey,
      ...(options.model ? { model: options.model } : {}),
      ...(options.agentCode ? { agentCode: options.agentCode } : {}),
      ...(options.prompt?.trim() ? { prompt: options.prompt } : {}),
      ...(options.context === undefined ? {} : { context: options.context }),
      messages: options.messages,
      tools: toolDescriptors,
    }),
    signal: options.signal,
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
  if (!response.body) throw new Error('Pi 通道没有返回流')

  let buffer = ''
  let doneText = ''
  let finished = false
  const consume = async (frame) => {
    const lines = frame.split('\n')
    let event = 'message'
    const dataLines = []
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    if (dataLines.length === 0) return
    const data = JSON.parse(dataLines.join('\n'))
    if (event === 'text') {
      options.onText?.(data.text ?? '')
    } else if (event === 'thinking') {
      options.onThinking?.(data.text ?? '')
    } else if (event === 'tool_started') {
      options.onToolStarted?.(data)
    } else if (event === 'tool_finished') {
      options.onToolFinished?.(data)
    } else if (event === 'tool_call') {
      let result
      let error
      try {
        result = await options.onToolCall({ id: data.id, name: data.name, arguments: data.arguments }, options.signal ?? new AbortController().signal)
      } catch (reason) {
        error = reason instanceof Error ? reason.message : String(reason)
      }
      await postToolResult({ toolResult, headers, fetchImpl, runId, callId: data.id, result, error, signal: options.signal })
    } else if (event === 'done') {
      doneText = data.text ?? doneText
      finished = true
    } else if (event === 'error') {
      throw new Error(data.message || 'Pi 页面助手请求失败')
    }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let boundary
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        await consume(frame)
      }
    }
    buffer += decoder.decode()
    if (buffer.trim() !== '') await consume(buffer)
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  if (!finished) throw new Error('Pi 通道在完成前断开')
  return doneText
}

async function postToolResult({ toolResult, headers, fetchImpl, runId, callId, result, error, signal }) {
  const response = await fetchImpl(toolResult, {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify({ runId, callId, ...(error === undefined ? { result: result ?? null } : { error }) }),
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) throw new Error(await errorTextOf(response))
}

async function errorTextOf(response) {
  const text = await response.text().catch(() => '')
  if (text === '') return `HTTP ${response.status}`
  try {
    const data = JSON.parse(text)
    return String(data?.message ?? data?.msg ?? text)
  } catch {
    return text
  }
}
