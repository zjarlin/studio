/** OpenAI Responses 协议的纯函数层：请求体组装与 SSE 事件归一化，可独立单测。 */

export const DEFAULT_RESPONSES_BASE_URL = 'https://api.openai.com/v1'

/** 允许以 `https://host` 形式填写，只对根路径补 `/v1`；已有路径（含网关前缀）保持原样。 */
export const normalizeResponsesBaseUrl = (baseUrl) => {
  if (typeof baseUrl !== 'string') return ''
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    if (!url.pathname || url.pathname === '/') return `${trimmed}/v1`
  } catch {
    return trimmed
  }
  return trimmed
}

export const responsesEndpoint = (baseUrl, path) =>
  `${normalizeResponsesBaseUrl(baseUrl)}/${String(path || '').replace(/^\/+/, '')}`

const messageText = (message) => {
  const pieces = []
  const text = typeof message?.content === 'string' ? message.content.trim() : ''
  if (text) pieces.push(text)
  for (const attachment of message?.attachments || []) {
    if (attachment?.textContent) {
      pieces.push(`[附件：${attachment.name || '未命名'}]\n${attachment.textContent}`)
    }
  }
  return pieces.join('\n\n')
}

const imageParts = (message) =>
  (message?.attachments || [])
    .filter((attachment) => attachment?.dataUrl)
    .map((attachment) => ({ type: 'input_image', image_url: attachment.dataUrl }))

/** 本地历史消息 → Responses `input` 数组；问候语等 localOnly 消息不进入上下文。 */
export const responsesInputFromMessages = (messages) => {
  const input = []
  for (const message of messages || []) {
    if (!message || message.localOnly) continue
    const text = messageText(message)
    const images = imageParts(message)
    if (!text && images.length === 0) continue
    if (message.role === 'assistant') {
      input.push({ role: 'assistant', content: text })
      continue
    }
    if (images.length === 0) {
      input.push({ role: 'user', content: text })
      continue
    }
    input.push({
      role: 'user',
      content: [...(text ? [{ type: 'input_text', text }] : []), ...images],
    })
  }
  return input
}

/** 只把用户明确选择的思考强度映射为 `reasoning.effort`，关闭/自动时不下发该字段。 */
export const buildResponsesBody = ({ model, input, thinkingIntensity, instructions }) => {
  const body = { model, input, stream: true }
  if (['low', 'medium', 'high'].includes(thinkingIntensity)) {
    body.reasoning = { effort: thinkingIntensity }
  }
  if (typeof instructions === 'string' && instructions.trim()) {
    body.instructions = instructions.trim()
  }
  return body
}

const errorMessageFrom = (payload) => {
  if (!payload || typeof payload !== 'object') return ''
  if (typeof payload.message === 'string' && payload.message) return payload.message
  if (payload.error && typeof payload.error === 'object') {
    if (typeof payload.error.message === 'string') return payload.error.message
  }
  if (typeof payload.error === 'string') return payload.error
  return ''
}

/** 单条 Responses SSE → 归一化事件。未知事件返回 `{ kind: 'ignored' }`。 */
export const parseResponsesEvent = (eventName, raw) => {
  if (typeof raw !== 'string' || !raw.trim()) return { kind: 'ignored' }
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    return { kind: 'ignored' }
  }
  if (!payload || typeof payload !== 'object') return { kind: 'ignored' }
  const type = typeof payload.type === 'string' ? payload.type : eventName

  if (type === 'response.output_text.delta' || type === 'response.refusal.delta') {
    const text = typeof payload.delta === 'string' ? payload.delta : ''
    return text ? { kind: 'delta', text } : { kind: 'ignored' }
  }
  if (type === 'response.completed' || type === 'response.incomplete') {
    const response = payload.response || {}
    return { kind: 'done', responseId: typeof response.id === 'string' ? response.id : undefined }
  }
  if (type === 'response.failed' || type === 'error') {
    return { kind: 'error', message: errorMessageFrom(payload) || '模型请求失败' }
  }
  if (type === 'response.output_item.added' || type === 'response.output_item.done') {
    const item = payload.item || {}
    if (item.type === 'function_call') {
      const name = item.name || 'function_call'
      return {
        kind: type.endsWith('added') ? 'tool_started' : 'tool_result',
        name,
        text: type.endsWith('added') ? `调用工具：${name}` : `工具完成：${name}`,
      }
    }
  }
  return { kind: 'ignored' }
}
