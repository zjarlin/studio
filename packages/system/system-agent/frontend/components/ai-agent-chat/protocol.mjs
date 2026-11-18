/** `/ai/agent` 流与历史消息的纯函数协议层，可独立单测。 */

export const DEFAULT_THINKING_OPTIONS = [
  { label: '关闭', value: 'off' },
  { label: '默认', value: 'auto' },
  { label: '低', value: 'low' },
  { label: '中', value: 'medium' },
  { label: '高', value: 'high' },
]

const maybeJson = (value) => {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!text.startsWith('[') && !text.startsWith('{')) return value
  try {
    return JSON.parse(text)
  } catch {
    return value
  }
}

const textOf = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const text = String(value).trim()
  return text || undefined
}

const numberOrUndefined = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

const unwrapData = (payload) => {
  const value = maybeJson(payload)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value
  return record.data && typeof record.data === 'object' && !Array.isArray(record.data)
    ? unwrapData(record.data)
    : record
}

const asArray = (payload) => {
  const value = maybeJson(payload)
  if (Array.isArray(value)) return value
  if (!value || typeof value !== 'object') return []
  const record = value
  const list = record.list ?? record.records ?? record.models ?? record.data
  if (list === value) return []
  return asArray(list)
}

export const parseStreamPayload = (raw) => {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export const normalizeModelOptions = (payload) => {
  const source = unwrapData(payload)
  const list = Array.isArray(source) ? source : asArray(source)
  const models = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item
    const name = textOf(record.name ?? record.model ?? record.code ?? record.value ?? record.label ?? record.id)
    if (!name) continue
    const contextWindowTokens = numberOrUndefined(
      record.contextWindowTokens ??
        record.context_window_tokens ??
        record.contextWindow ??
        record.context_window ??
        record.contextLength ??
        record.context_length ??
        record.maxContextTokens ??
        record.max_context_tokens ??
        record.maxModelLen ??
        record.max_model_len,
    )
    models.push({
      name,
      ...(contextWindowTokens !== undefined && contextWindowTokens > 0
        ? { contextWindowTokens }
        : {}),
      ...(typeof record.defaultModel === 'boolean' ? { defaultModel: record.defaultModel } : {}),
    })
  }
  const deduped = new Map()
  for (const model of models) {
    const previous = deduped.get(model.name)
    const merged = {
      name: model.name,
      ...(previous || model
        ? {
            ...(previous?.contextWindowTokens ?? model.contextWindowTokens) !== undefined
              ? { contextWindowTokens: previous?.contextWindowTokens ?? model.contextWindowTokens }
              : {},
            ...(previous?.defaultModel || model.defaultModel
              ? { defaultModel: true }
              : {}),
          }
        : {}),
    }
    deduped.set(model.name, merged)
  }
  return Array.from(deduped.values())
}

export const normalizeChatOptions = (payload) => {
  const source = unwrapData(payload) || {}
  const rawOptions = Array.isArray(source.thinkingIntensities) ? source.thinkingIntensities : []
  const thinkingIntensities = rawOptions
    .map((item) => {
      if (!item || typeof item !== 'object') return undefined
      const label = textOf(item.label ?? item.name)
      const value = textOf(item.value ?? item.code ?? item.name)
      return label && value ? { label, value } : undefined
    })
    .filter(Boolean)
  return {
    thinkingIntensities:
      thinkingIntensities.length > 0 ? thinkingIntensities : DEFAULT_THINKING_OPTIONS.map((item) => ({ ...item })),
  }
}

export const normalizeConversationPage = (payload) => {
  const source = unwrapData(payload) || {}
  const list = asArray(source)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined
      const conversationId = textOf(item.conversationId ?? item.id)
      if (!conversationId) return undefined
      const updateTime = numberOrUndefined(item.updateTime) ?? Date.now()
      return {
        conversationId,
        title: textOf(item.title),
        createTime: numberOrUndefined(item.createTime) ?? updateTime,
        updateTime,
      }
    })
    .filter(Boolean)
  const total = numberOrUndefined(source.total)
  return { list, total: total ?? list.length }
}

export const normalizeAttachments = (payload) =>
  asArray(payload)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined
      const name = textOf(item.name)
      const size = numberOrUndefined(item.size)
      if (!name || size === undefined) return undefined
      const id = textOf(item.id ?? item.fileId)
      return {
        ...(id ? { id } : {}),
        name,
        size,
        ...(textOf(item.type) ? { type: textOf(item.type) } : {}),
      }
    })
    .filter(Boolean)

export const normalizeKnowledgeContext = (payload) => {
  const source = unwrapData(payload)
  if (!source || typeof source !== 'object' || Array.isArray(source)) return undefined
  const segments = Array.isArray(source.segments)
    ? source.segments
        .map((item) => {
          if (!item || typeof item !== 'object') return undefined
          const id = numberOrUndefined(item.id)
          const documentId = numberOrUndefined(item.documentId)
          const documentName = textOf(item.documentName)
          const content = textOf(item.content)
          if (id === undefined || documentId === undefined || !documentName || !content) return undefined
          return {
            id,
            documentId,
            documentName,
            content,
            ...(numberOrUndefined(item.score) !== undefined ? { score: numberOrUndefined(item.score) } : {}),
          }
        })
        .filter(Boolean)
    : []
  const graphRelations = Array.isArray(source.graphRelations)
    ? source.graphRelations
        .map((item) => {
          if (!item || typeof item !== 'object') return undefined
          const subject = textOf(item.subject)
          const predicate = textOf(item.predicate)
          const objectValue = textOf(item.objectValue)
          if (!subject || !predicate || !objectValue) return undefined
          return {
            ...(textOf(item.id) ? { id: textOf(item.id) } : {}),
            subject,
            predicate,
            objectValue,
            ...(textOf(item.context) ? { context: textOf(item.context) } : {}),
            ...(numberOrUndefined(item.confidence) !== undefined
              ? { confidence: numberOrUndefined(item.confidence) }
              : {}),
          }
        })
        .filter(Boolean)
    : []
  if (segments.length === 0 && graphRelations.length === 0) return undefined
  return {
    segments,
    graphRelations,
    ...(textOf(source.summary) ? { summary: textOf(source.summary) } : {}),
  }
}

export const mergeKnowledgeContext = (current, incoming) => {
  if (!current) return incoming
  if (!incoming) return current
  const segments = new Map()
  for (const item of [...current.segments, ...incoming.segments]) segments.set(item.id, item)
  const relations = new Map()
  for (const item of [...current.graphRelations, ...incoming.graphRelations]) {
    relations.set(item.id ?? `${item.subject}:${item.predicate}:${item.objectValue}`, item)
  }
  return {
    segments: Array.from(segments.values()),
    graphRelations: Array.from(relations.values()),
    summary: incoming.summary ?? current.summary,
  }
}

export const isWriteOperationReviewPayload = (payload) => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
  return Boolean(payload.reviewId && payload.operationType && Array.isArray(payload.tables))
}

export const normalizeWriteOperationReviewPayload = (payload) => {
  if (!isWriteOperationReviewPayload(payload)) return undefined
  return {
    reviewId: String(payload.reviewId),
    operationType: String(payload.operationType),
    title: textOf(payload.title) ?? '写操作确认',
    message: textOf(payload.message) ?? '请核对表格内容后确认。',
    phase: textOf(payload.phase) ?? 'review',
    confirmationRequired: payload.confirmationRequired !== false,
    issues: Array.isArray(payload.issues) ? payload.issues : [],
    tables: payload.tables.map((table) => {
      if (!table || typeof table !== 'object') return undefined
      return {
        key: String(table.key),
        title: textOf(table.title) ?? String(table.key),
        columns: Array.isArray(table.columns) ? table.columns : [],
        rows: Array.isArray(table.rows) ? table.rows.map((row) => ({ ...row })) : [],
        minRows: numberOrUndefined(table.minRows) ?? 1,
        maxRows: numberOrUndefined(table.maxRows) ?? 100,
        allowAddRows: table.allowAddRows === true,
        allowDeleteRows: table.allowDeleteRows === true,
      }
    }).filter(Boolean),
  }
}

export const normalizeHistoryMessages = (payload) =>
  asArray(payload)
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined
      const role = item.role === 'assistant' || item.role === 'user'
        ? item.role
        : String(item.messageType || '').toUpperCase() === 'ASSISTANT'
          ? 'assistant'
          : String(item.messageType || '').toUpperCase() === 'USER'
            ? 'user'
            : undefined
      if (!role) return undefined
      const id = item.id ?? item.messageId
      const conversationId = item.conversationId
      if (id === undefined || conversationId === undefined) return undefined
      const metadata = item.metadata && typeof item.metadata === 'object' ? item.metadata : {}
      const structured = unwrapData(metadata.structuredOutput)?.payload
      const review = normalizeWriteOperationReviewPayload(structured)
      return {
        id: String(id),
        role,
        content: role === 'user' ? textOf(metadata.displayText) ?? '' : String(item.content ?? ''),
        ...(review?.confirmationRequired ? { status: '等待确认' } : {}),
        ...(textOf(metadata.scene) ? { scene: textOf(metadata.scene) } : {}),
        ...(review ? { structuredOutput: review } : {}),
        ...(normalizeKnowledgeContext(item.knowledgeContext)
          ? { knowledgeContext: normalizeKnowledgeContext(item.knowledgeContext) }
          : {}),
        attachments: normalizeAttachments(metadata.attachments),
        toolEvents: [],
        ...(textOf(item.createTime) ? { createTime: textOf(item.createTime) } : {}),
      }
    })
    .filter(Boolean)
    .sort((left, right) => Number(left.id) - Number(right.id))

export const estimateTextTokens = (text, charsPerToken = 4) => {
  const value = String(text || '').trim()
  return value ? Math.ceil(value.length / charsPerToken) : 0
}

export const formatTokenCount = (value) => {
  const compact = (number) => (Number.isInteger(number) ? String(number) : number.toFixed(1).replace(/\.0$/, ''))
  if (value >= 1_000_000) return `${compact(value / 1_000_000)}M`
  if (value >= 1_000) return `${compact(value / 1_000)}K`
  return String(value)
}

export const formatFileSize = (size) => {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  return `${(size / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

export const buildClientContextJson = ({ pageContext, scene, placement, knowledgeMode }) => {
  if (!pageContext && !knowledgeMode) return undefined
  return JSON.stringify({
    ...(pageContext || {}),
    scene,
    placement,
    ...(knowledgeMode
      ? {
          contextModes: ['knowledge'],
          payloadTypes: ['knowledge', 'knowledge_context'],
          knowledgeRetrieval: { vectorSearch: true, graphSearch: true, includeReferences: true },
        }
      : {}),
  })
}
