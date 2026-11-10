import type { AgentSettings, ChatMessage, Conversation } from './types'

/** 直连模式下的浏览器本地持久化：会话与接口配置，不上传任何后台。 */

const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

const writeJson = (key: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式或配额不足时静默降级为内存态，不阻塞对话。
  }
}

const withoutRawFile = (message: ChatMessage): ChatMessage => ({
  ...message,
  attachments: message.attachments?.map((attachment) => {
    const { rawFile, ...rest } = attachment
    void rawFile
    return rest
  }),
})

export interface StoredConversation extends Conversation {
  messages: ChatMessage[]
}

export const settingsStorageKey = (key: string): string => `${key}:settings`
export const conversationStorageKey = (key: string, baseUrl: string): string =>
  `${key}:conversations:${baseUrl || 'default'}`

export const loadAgentSettings = (key: string, fallback: AgentSettings): AgentSettings => {
  const stored = readJson<Partial<AgentSettings>>(settingsStorageKey(key), {})
  return {
    baseUrl: stored.baseUrl ?? fallback.baseUrl,
    apiKey: stored.apiKey ?? fallback.apiKey,
    model: stored.model ?? fallback.model,
  }
}

export const saveAgentSettings = (key: string, settings: AgentSettings): void => {
  writeJson(settingsStorageKey(key), {
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
  })
}

export const loadStoredConversations = (key: string): StoredConversation[] => {
  const records = readJson<StoredConversation[]>(key, [])
  if (!Array.isArray(records)) return []
  return records
    .filter((record) => record && typeof record.conversationId === 'string')
    .sort((a, b) => (b.updateTime || 0) - (a.updateTime || 0))
}

export const saveStoredConversation = (key: string, conversation: StoredConversation): void => {
  const records = loadStoredConversations(key).filter(
    (record) => record.conversationId !== conversation.conversationId,
  )
  records.unshift({ ...conversation, messages: conversation.messages.map(withoutRawFile) })
  writeJson(key, records)
}

export const deleteStoredConversation = (key: string, conversationId: string): void => {
  const records = loadStoredConversations(key).filter(
    (record) => record.conversationId !== conversationId,
  )
  writeJson(key, records)
}
