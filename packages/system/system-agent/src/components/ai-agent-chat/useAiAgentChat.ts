import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { aiAgentApi } from './api'
import {
  conversationStorageKey,
  loadAgentSettings,
  loadStoredConversations,
  saveAgentSettings,
  saveStoredConversation,
  deleteStoredConversation,
} from './localStore'
import { DEFAULT_RESPONSES_BASE_URL, buildResponsesBody, normalizeResponsesBaseUrl, responsesInputFromMessages } from './responses.mjs'
import type { ResponsesEvent } from './responses.mjs'
import { responsesApi } from './responsesApi'
import {
  buildClientContextJson,
  estimateTextTokens,
  formatFileSize,
  formatTokenCount,
  mergeKnowledgeContext,
  normalizeKnowledgeContext,
  normalizeWriteOperationReviewPayload,
  parseStreamPayload,
} from './protocol.mjs'
import type {
  AgentSettings,
  AiAgentChatProps,
  ChatAttachment,
  ChatMessage,
  Conversation,
  ModelOption,
  QueuedPrompt,
  ThinkingOption,
} from './types'

const NEW_CONVERSATION_TITLE = '新会话'
const FAILURE_MESSAGE = '暂时无法回答你的问题'
const DEFAULT_SCENE = 'global.ai-agent'
const WRITE_OPERATION_REVIEW = 'write_operation_review'
const CONVERSATION_PAGE_SIZE = 20
const CONTEXT_WINDOW_CHARS_PER_TOKEN = 4
const HISTORY_TITLE_MAX_LENGTH = 22
const DEFAULT_MAX_ATTACHMENT_COUNT = 5
const DEFAULT_MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024
const DEFAULT_MAX_ATTACHMENT_TOTAL_SIZE = 20 * 1024 * 1024
const ATTACHMENT_EXTENSIONS = ['csv', 'doc', 'docx', 'json', 'md', 'pdf', 'ppt', 'pptx', 'txt', 'xls', 'xlsx']
const DIRECT_ATTACHMENT_EXTENSIONS = ['csv', 'json', 'md', 'txt', 'png', 'jpg', 'jpeg', 'webp', 'gif']
const DIRECT_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
const DIRECT_TEXT_LIMIT = 200_000
const DIRECT_THINKING_OPTIONS = [
  { label: '关闭', value: 'off' },
  { label: '低', value: 'low' },
  { label: '中', value: 'medium' },
  { label: '高', value: 'high' },
]

let localSeed = 0
const nextLocalId = (prefix: string): string => `${prefix}-${Date.now()}-${(localSeed += 1)}`

const defaultAssistantMessage = (assistantName: string): ChatMessage => ({
  id: 1,
  role: 'assistant',
  content: `您好！我是你的专属 AI 智能助手，${assistantName}！`,
  toolEvents: [],
  localOnly: true,
})

interface UseAiAgentChatOptions extends AiAgentChatProps {
  basePath?: string
  uploadUrl?: string
}

const fileExtension = (name: string): string => name.split('.').pop()?.toLowerCase() || ''

/** 面板本身是 4000 级遮罩，Element Plus 弹层必须显式抬高，否则消息会被压在面板后面。 */
const POPUP_Z_INDEX = 4100
const notify = (type: 'success' | 'warning' | 'error' | 'info', message: string): void => {
  ElMessage({ type, message, zIndex: POPUP_Z_INDEX })
}

export function useAiAgentChat(options: UseAiAgentChatOptions) {
  const scene = options.scene || DEFAULT_SCENE
  const assistantName = options.assistantName || 'AI 助手'
  const transport = options.transport || 'responses'
  const isDirect = transport === 'responses'
  const storageKey = options.storageKey || 'ai-agent-chat'
  const settings = reactive<AgentSettings>(
    loadAgentSettings(storageKey, {
      baseUrl: options.baseUrl || DEFAULT_RESPONSES_BASE_URL,
      apiKey: options.apiKey || '',
      model: options.defaultModel || '',
    }),
  )
  const maxAttachmentCount = options.maxAttachmentCount ?? DEFAULT_MAX_ATTACHMENT_COUNT
  const maxAttachmentSize = options.maxAttachmentSize ?? DEFAULT_MAX_ATTACHMENT_SIZE
  const maxAttachmentTotalSize = options.maxAttachmentTotalSize ?? DEFAULT_MAX_ATTACHMENT_TOTAL_SIZE
  const attachmentAccept =
    options.attachmentAccept ||
    (isDirect ? DIRECT_ATTACHMENT_EXTENSIONS : ATTACHMENT_EXTENSIONS).map((item) => `.${item}`).join(',')

  const initialized = ref(false)
  const streaming = ref(false)
  const prompt = ref('')
  const messages = ref<ChatMessage[]>([defaultAssistantMessage(assistantName)])
  const conversations = ref<Conversation[]>([])
  const pendingConversationIds = ref(new Set<string>())
  const activeConversationId = ref<string>()
  const conversationLoading = ref(false)
  const conversationPageNo = ref(0)
  const conversationTotal = ref(0)
  const promptQueue = ref<QueuedPrompt[]>([])
  const composerAttachments = ref<ChatAttachment[]>([])
  const selectedModel = ref(settings.model)
  const modelOptions = ref<ModelOption[]>([])
  const modelLoading = ref(false)
  const knowledgeMode = ref(false)
  const thinkingIntensityOptions = ref<ThinkingOption[]>([{ label: '关闭', value: 'off' }])
  const selectedThinkingIntensity = ref('off')
  const activeRunId = ref<string>()
  const activeUserMessage = ref<ChatMessage>()
  const activeAssistantMessage = ref<ChatMessage>()
  const deletingConversationId = ref<string>()
  let streamController: AbortController | undefined
  let conversationRefreshTimer: number | undefined

  const scheduleConversationRefresh = (): void => {
    if (conversationRefreshTimer) window.clearTimeout(conversationRefreshTimer)
    conversationRefreshTimer = window.setTimeout(() => {
      if (conversations.value.length <= CONVERSATION_PAGE_SIZE) void loadConversationPage(true)
    }, 1500)
  }

  const selectedModelInfo = computed(() => {
    if (!selectedModel.value) return modelOptions.value.find((item) => item.defaultModel)
    return modelOptions.value.find((item) => item.name === selectedModel.value)
  })
  const effectiveModel = computed(() => selectedModel.value.trim() || settings.model.trim())
  const endpointConfigured = computed(() =>
    Boolean(settings.baseUrl.trim() && settings.apiKey.trim() && effectiveModel.value),
  )
  const conversationStoreKey = (): string =>
    conversationStorageKey(storageKey, normalizeResponsesBaseUrl(settings.baseUrl))
  const modelContextWindowTokens = computed(() => selectedModelInfo.value?.contextWindowTokens)
  const selectedModelLabel = computed(() => selectedModel.value || '默认')
  const queuedCount = computed(() => promptQueue.value.length)
  const queueStatusText = computed(() => {
    if (streaming.value && queuedCount.value > 0) return `生成中 · 队列 ${queuedCount.value} 条`
    if (streaming.value) return '生成中 · 可继续输入'
    if (queuedCount.value > 0) return `队列 ${queuedCount.value} 条`
    return ''
  })
  const canSend = computed(
    () =>
      (!isDirect || endpointConfigured.value) &&
      composerAttachments.value.every((item) => item.status === 'ready') &&
      (Boolean(prompt.value.trim()) || composerAttachments.value.length > 0),
  )
  const conversationHasMore = computed(() => conversations.value.length < conversationTotal.value)
  const conversationTokenUsage = computed(() => {
    const text = [
      ...messages.value.map((item) => item.content),
      ...promptQueue.value.map((item) => item.text),
      prompt.value,
    ].join('\n')
    return estimateTextTokens(text, CONTEXT_WINDOW_CHARS_PER_TOKEN)
  })
  const contextWindowLabel = computed(() =>
    modelContextWindowTokens.value
      ? `${formatTokenCount(conversationTokenUsage.value)} / ${formatTokenCount(modelContextWindowTokens.value)}`
      : '',
  )
  const contextWindowTitle = computed(() =>
    modelContextWindowTokens.value
      ? `当前对话已估算使用 ${conversationTokenUsage.value} tokens / 模型总上下文 ${modelContextWindowTokens.value} tokens`
      : '',
  )

  const selectedThinkingIntensityLabel = computed(
    () =>
      thinkingIntensityOptions.value.find((item) => item.value === selectedThinkingIntensity.value)?.label ||
      thinkingIntensityOptions.value[0]?.label ||
      '',
  )
  const requestThinkingIntensity = computed(() =>
    selectedThinkingIntensity.value === 'auto' ? undefined : selectedThinkingIntensity.value,
  )

  const formatConversationTitle = (conversation: Conversation): string => {
    const title = conversation.title?.trim() || NEW_CONVERSATION_TITLE
    return title.length <= HISTORY_TITLE_MAX_LENGTH ? title : `${title.slice(0, HISTORY_TITLE_MAX_LENGTH)}…`
  }
  const formatConversationTime = (conversation: Conversation): string =>
    new Date(conversation.updateTime || conversation.createTime).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })

  const upsertConversation = (conversation: Conversation): void => {
    conversations.value = [
      conversation,
      ...conversations.value.filter((item) => item.conversationId !== conversation.conversationId),
    ]
  }
  const touchConversation = (conversationId: string, title?: string): void => {
    const existing = conversations.value.find((item) => item.conversationId === conversationId)
    upsertConversation({
      conversationId,
      title: title ?? existing?.title ?? NEW_CONVERSATION_TITLE,
      createTime: existing?.createTime ?? Date.now(),
      updateTime: Date.now(),
    })
  }
  const ensureConversation = (): string => {
    if (activeConversationId.value) {
      touchConversation(activeConversationId.value)
      return activeConversationId.value
    }
    const conversationId = nextLocalId('conversation')
    activeConversationId.value = conversationId
    pendingConversationIds.value.add(conversationId)
    touchConversation(conversationId)
    return conversationId
  }

  const loadConversationPage = async (reset = false): Promise<void> => {
    if (!reset && !conversationHasMore.value) return
    if (conversationLoading.value) return
    conversationLoading.value = true
    const pageNo = reset ? 1 : conversationPageNo.value + 1
    try {
      if (isDirect) {
        const records = loadStoredConversations(conversationStoreKey())
        const page = records.slice((pageNo - 1) * CONVERSATION_PAGE_SIZE, pageNo * CONVERSATION_PAGE_SIZE)
        const seen = new Set(conversations.value.map((item) => item.conversationId))
        const incoming = page.filter((item) => !seen.has(item.conversationId))
        conversations.value = reset ? page : [...conversations.value, ...incoming]
        conversationPageNo.value = pageNo
        conversationTotal.value = records.length
        return
      }
      const page = await aiAgentApi.getConversationPage(
        { pageNo, pageSize: CONVERSATION_PAGE_SIZE },
        options.basePath,
      )
      const seen = new Set(conversations.value.map((item) => item.conversationId))
      const incoming = page.list.filter((item) => !seen.has(item.conversationId))
      conversations.value = reset ? page.list : [...conversations.value, ...incoming]
      conversationPageNo.value = pageNo
      conversationTotal.value = page.total
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '聊天记录加载失败')
    } finally {
      conversationLoading.value = false
    }
  }

  const loadOptions = async (): Promise<void> => {
    if (isDirect) {
      thinkingIntensityOptions.value = DIRECT_THINKING_OPTIONS.map((item) => ({ ...item }))
      if (!thinkingIntensityOptions.value.some((item) => item.value === selectedThinkingIntensity.value)) {
        selectedThinkingIntensity.value = 'off'
      }
      return
    }
    try {
      const result = await aiAgentApi.getOptions(options.basePath)
      if (result.thinkingIntensities.length > 0) thinkingIntensityOptions.value = result.thinkingIntensities
      if (!thinkingIntensityOptions.value.some((item) => item.value === selectedThinkingIntensity.value)) {
        selectedThinkingIntensity.value = thinkingIntensityOptions.value[0]?.value || 'off'
      }
    } catch {
      // 选项接口不可用时继续使用内置档位，不阻塞对话。
    }
  }

  const loadModels = async (): Promise<void> => {
    if (isDirect) {
      modelOptions.value = settings.model ? [{ name: settings.model }] : []
      return
    }
    if (modelOptions.value.length > 0 || modelLoading.value) return
    modelLoading.value = true
    try {
      modelOptions.value = await aiAgentApi.getModels(options.basePath)
    } catch {
      modelOptions.value = []
    } finally {
      modelLoading.value = false
    }
  }

  const initialize = (): void => {
    if (initialized.value) return
    initialized.value = true
    void loadConversationPage(true)
    void loadModels()
    void loadOptions()
  }

  const pushMessage = (message: ChatMessage): ChatMessage => {
    messages.value.push(message)
    return messages.value[messages.value.length - 1]
  }
  const appendUserMessage = (text: string, attachments: ChatAttachment[] = []): ChatMessage =>
    pushMessage({
      id: nextLocalId('message'),
      role: 'user',
      content: text,
      status: '发送中',
      scene,
      attachments: attachments.map((item) => ({ ...item })),
      toolEvents: [],
    })
  const appendAssistantMessage = (): ChatMessage =>
    pushMessage({
      id: nextLocalId('message'),
      role: 'assistant',
      content: '',
      status: '思考中',
      toolEvents: [],
    })

  const formatSceneName = (value?: string): string => {
    if (!value) return ''
    return value === DEFAULT_SCENE ? assistantName : value
  }

  const handleStreamPayload = (message: ChatMessage, payload: Record<string, any>): void => {
    if (!payload || typeof payload !== 'object') return

    const conversationId = payload.metadata?.conversationId ?? payload.metadata?.conversation_id
    if (typeof conversationId === 'string' || typeof conversationId === 'number') {
      const confirmedId = String(conversationId)
      if (!activeConversationId.value) activeConversationId.value = confirmedId
      pendingConversationIds.value.delete(confirmedId)
    }

    if (payload.type === 'done') {
      finishAssistant(message)
      finishRun()
      return
    }
    if (payload.type === 'error') {
      message.status = FAILURE_MESSAGE
      notify('error', FAILURE_MESSAGE)
      finishRun()
      return
    }
    if (payload.payloadType === 'knowledge_context') {
      const incoming = mergeKnowledgeContext(
        message.knowledgeContext,
        normalizeKnowledgeContext(payload.payload),
      )
      if (incoming) {
        message.knowledgeContext = incoming
        if (!message.content) message.status = '已检索知识库'
      }
      return
    }
    if (payload.type === 'message' && payload.content) {
      message.status = '生成中'
      message.content += payload.content
      return
    }
    if (payload.type === 'structured_output' && payload.payloadType === WRITE_OPERATION_REVIEW) {
      const review = normalizeWriteOperationReviewPayload(payload.payload)
      if (review) {
        message.structuredOutput = review
        message.status = '等待确认'
      }
      return
    }
    if (payload.type === 'tool_started' || payload.type === 'tool_result' || payload.type === 'tool_error') {
      const toolName = payload.toolName || '未知工具'
      const text =
        payload.type === 'tool_started'
          ? `调用工具：${toolName}`
          : payload.type === 'tool_error'
            ? `工具失败：${toolName} ${payload.error || ''}`
            : `工具完成：${toolName}`
      message.toolEvents.push({ id: message.toolEvents.length + 1, type: payload.type, text })
      return
    }
    if (payload.type === 'input_required') {
      message.status = message.structuredOutput ? '等待确认' : '等待输入'
      if (payload.content) message.content += `${message.content ? '\n' : ''}${payload.content}`
    }
  }

  const finishAssistant = (message: ChatMessage): void => {
    if (!message.status || message.status === '生成中' || message.status === '思考中') {
      message.status = '完成'
    }
  }

  const persistActiveConversation = (): void => {
    if (!isDirect) return
    const conversationId = activeConversationId.value
    if (!conversationId) return
    const firstUser = messages.value.find((item) => item.role === 'user')
    const title = (firstUser?.content || NEW_CONVERSATION_TITLE).slice(0, HISTORY_TITLE_MAX_LENGTH)
    const existing = conversations.value.find((item) => item.conversationId === conversationId)
    const now = Date.now()
    saveStoredConversation(conversationStoreKey(), {
      conversationId,
      title,
      createTime: existing?.createTime || now,
      updateTime: now,
      messages: messages.value,
    })
    touchConversation(conversationId, title)
  }

  const finishRun = (): void => {
    if (isDirect) persistActiveConversation()
    streamController = undefined
    if (activeUserMessage.value) activeUserMessage.value.status = undefined
    activeRunId.value = undefined
    activeUserMessage.value = undefined
    activeAssistantMessage.value = undefined
    streaming.value = false
    scheduleConversationRefresh()
    void processQueue()
  }

  const handleStreamMessage = (runId: string, raw: string): void => {
    if (activeRunId.value !== runId || !activeAssistantMessage.value) return
    const payload = parseStreamPayload(raw)
    if (!payload) return
    handleStreamPayload(activeAssistantMessage.value, payload)
  }

  const handleStreamFailure = (runId: string): void => {
    if (activeRunId.value !== runId) return
    if (activeAssistantMessage.value) activeAssistantMessage.value.status = FAILURE_MESSAGE
    notify('error', FAILURE_MESSAGE)
    finishRun()
  }

  const handleStreamClose = (runId: string): void => {
    if (activeRunId.value !== runId) return
    if (activeAssistantMessage.value) finishAssistant(activeAssistantMessage.value)
    finishRun()
  }

  const handleResponsesEvent = (runId: string, event: ResponsesEvent): void => {
    if (activeRunId.value !== runId || !activeAssistantMessage.value) return
    const message = activeAssistantMessage.value
    if (event.kind === 'delta' && event.text) {
      message.status = '生成中'
      message.content += event.text
      return
    }
    if ((event.kind === 'tool_started' || event.kind === 'tool_result') && event.text) {
      message.toolEvents.push({
        id: message.toolEvents.length + 1,
        type: event.kind,
        text: event.text,
      })
      return
    }
    if (event.kind === 'done') {
      finishAssistant(message)
      finishRun()
      return
    }
    if (event.kind === 'error') {
      message.status = event.message || FAILURE_MESSAGE
      notify('error', event.message || FAILURE_MESSAGE)
      finishRun()
    }
  }

  const handleResponsesFailure = (runId: string, error?: unknown): void => {
    if (activeRunId.value !== runId) return
    const text = error instanceof Error && error.message ? error.message : FAILURE_MESSAGE
    if (activeAssistantMessage.value) activeAssistantMessage.value.status = text
    notify('error', text)
    finishRun()
  }

  const runDirectPrompt = async (queueItem: QueuedPrompt): Promise<void> => {
    const userMessage = queueItem.userMessage ?? appendUserMessage(queueItem.displayText, queueItem.attachments)
    userMessage.status = '发送中'
    queueItem.userMessage = userMessage

    const assistantMessage = queueItem.assistantMessage ?? appendAssistantMessage()
    assistantMessage.status = '思考中'
    queueItem.assistantMessage = assistantMessage

    if (!endpointConfigured.value) {
      userMessage.status = undefined
      assistantMessage.status = '未配置接口'
      notify('warning', '请先在右上角设置里填写 Base URL、API Key 与模型')
      void processQueue()
      return
    }

    streaming.value = true
    activeRunId.value = queueItem.runId
    activeUserMessage.value = userMessage
    activeAssistantMessage.value = assistantMessage
    streamController = new AbortController()
    const runId = queueItem.runId
    touchConversation(ensureConversation())

    try {
      await responsesApi.stream({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        body: buildResponsesBody({
          model: queueItem.model || effectiveModel.value,
          input: responsesInputFromMessages(messages.value),
          thinkingIntensity: queueItem.thinkingIntensity,
        }),
        signal: streamController.signal,
        onEvent: (event) => handleResponsesEvent(runId, event),
        onError: (error) => handleResponsesFailure(runId, error),
        onClose: () => handleStreamClose(runId),
      })
    } catch (error) {
      handleResponsesFailure(runId, error)
    }
  }

  const buildStreamRequest = (queueItem: QueuedPrompt) => ({
    runId: queueItem.runId,
    text: queueItem.text,
    displayText: queueItem.displayText,
    model: queueItem.model || undefined,
    thinkingIntensity: queueItem.thinkingIntensity,
    conversationId: ensureConversation(),
    scene: queueItem.scene,
    contextModes: queueItem.contextModes,
    clientContextJson: queueItem.clientContextJson,
    fileIds: queueItem.attachments.map((item) => item.fileId || item.id || '').filter(Boolean),
  })

  const runQueuedPrompt = async (queueItem: QueuedPrompt): Promise<void> => {
    if (isDirect) {
      await runDirectPrompt(queueItem)
      return
    }
    const userMessage = queueItem.userMessage ?? appendUserMessage(queueItem.displayText, queueItem.attachments)
    userMessage.status = '发送中'
    queueItem.userMessage = userMessage

    const assistantMessage = queueItem.assistantMessage ?? appendAssistantMessage()
    assistantMessage.status = queueItem.assistantMessage ? '保存中' : '思考中'
    queueItem.assistantMessage = assistantMessage

    streaming.value = true
    activeRunId.value = queueItem.runId
    activeUserMessage.value = userMessage
    activeAssistantMessage.value = assistantMessage
    streamController = new AbortController()
    const runId = queueItem.runId
    touchConversation(ensureConversation())

    try {
      await aiAgentApi.chatStream({
        body: buildStreamRequest(queueItem),
        signal: streamController.signal,
        basePath: options.basePath,
        onMessage: (raw) => handleStreamMessage(runId, raw),
        onError: () => handleStreamFailure(runId),
        onClose: () => handleStreamClose(runId),
      })
    } catch {
      handleStreamFailure(runId)
    }
  }

  const enqueuePrompt = (): void => {
    if (!canSend.value) return
    const text = prompt.value.trim()
    const attachments = composerAttachments.value.map((item) => ({ ...item }))
    const clientContextJson = isDirect
      ? undefined
      : buildClientContextJson({
          pageContext: options.pageContext,
          scene,
          placement: options.appearance === 'screen' ? 'screen_global_ai_agent' : 'admin_global_ai_agent',
          knowledgeMode: knowledgeMode.value,
        })
    const contextModes = !isDirect && knowledgeMode.value ? ['knowledge'] : []
    promptQueue.value.push({
      runId: nextLocalId('chat'),
      text,
      displayText: text || '请阅读附件',
      clientContextJson,
      model: selectedModel.value || undefined,
      thinkingIntensity: requestThinkingIntensity.value,
      scene,
      contextModes,
      attachments,
    })
    prompt.value = ''
    composerAttachments.value = []
    void processQueue()
  }

  const processQueue = async (): Promise<void> => {
    if (streaming.value) return
    const next = promptQueue.value.shift()
    if (!next) return
    await runQueuedPrompt(next)
  }

  const stopGeneration = (): void => {
    const runId = activeRunId.value
    streamController?.abort()
    streamController = undefined
    if (runId && !isDirect) void aiAgentApi.cancelChatStream(runId, options.basePath).catch(() => undefined)
    if (activeAssistantMessage.value) activeAssistantMessage.value.status = '已停止'
    if (activeUserMessage.value) activeUserMessage.value.status = undefined
    activeRunId.value = undefined
    activeUserMessage.value = undefined
    activeAssistantMessage.value = undefined
    streaming.value = false
    if (isDirect) persistActiveConversation()
    void processQueue()
  }

  const loadConversations = (): Promise<void> => loadConversationPage(true)

  const selectConversation = async (conversationId: string): Promise<void> => {
    if (streaming.value) {
      notify('warning', '当前正在生成，请稍后再切换聊天记录')
      return
    }
    activeConversationId.value = conversationId
    promptQueue.value = []
    composerAttachments.value = []
    if (isDirect) {
      const record = loadStoredConversations(conversationStoreKey()).find(
        (item) => item.conversationId === conversationId,
      )
      const loaded = (record?.messages || []).map((item) => ({ ...item, toolEvents: item.toolEvents || [] }))
      messages.value = loaded.length > 0 ? loaded : [defaultAssistantMessage(assistantName)]
      return
    }
    if (pendingConversationIds.value.has(conversationId)) {
      messages.value = [defaultAssistantMessage(assistantName)]
      return
    }
    try {
      const history = await aiAgentApi.getMessageList(conversationId, options.basePath)
      const loaded = history as unknown as ChatMessage[]
      messages.value = loaded.length > 0 ? loaded : [defaultAssistantMessage(assistantName)]
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '聊天记录加载失败')
    }
  }

  const startNewConversation = (): void => {
    if (streaming.value) {
      notify('warning', '当前正在生成，请稍后再新建对话')
      return
    }
    promptQueue.value = []
    composerAttachments.value = []
    messages.value = [defaultAssistantMessage(assistantName)]
    activeConversationId.value = undefined
    ensureConversation()
  }

  const removeLocalConversation = (conversationId: string): void => {
    conversations.value = conversations.value.filter((item) => item.conversationId !== conversationId)
    conversationTotal.value = Math.max(0, conversationTotal.value - 1)
    if (activeConversationId.value === conversationId) {
      activeConversationId.value = undefined
      messages.value = [defaultAssistantMessage(assistantName)]
    }
  }

  const deleteConversation = async (conversation: Conversation): Promise<void> => {
    if (streaming.value) {
      notify('warning', '当前正在生成，请稍后再删除聊天记录')
      return
    }
    if (deletingConversationId.value) return
    const title = conversation.title?.trim() || '新对话'
    try {
      await ElMessageBox.confirm(`删除“${title}”后，聊天记录将无法恢复。`, '删除对话', {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
        type: 'warning',
      })
    } catch {
      return
    }
    if (isDirect) {
      deleteStoredConversation(conversationStoreKey(), conversation.conversationId)
      pendingConversationIds.value.delete(conversation.conversationId)
      removeLocalConversation(conversation.conversationId)
      notify('success', '聊天记录已删除')
      return
    }
    if (pendingConversationIds.value.has(conversation.conversationId)) {
      pendingConversationIds.value.delete(conversation.conversationId)
      removeLocalConversation(conversation.conversationId)
      return
    }
    deletingConversationId.value = conversation.conversationId
    try {
      await aiAgentApi.deleteConversation(conversation.conversationId, options.basePath)
      removeLocalConversation(conversation.conversationId)
      notify('success', '聊天记录已删除')
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '聊天记录删除失败')
    } finally {
      deletingConversationId.value = undefined
    }
  }

  const validateAttachment = (attachment: ChatAttachment): string | undefined => {
    if (composerAttachments.value.length >= maxAttachmentCount) return `单次最多上传 ${maxAttachmentCount} 个附件`
    if (attachment.size <= 0) return `附件 ${attachment.name} 为空文件`
    if (attachment.size > maxAttachmentSize) return `附件 ${attachment.name} 超过 ${formatFileSize(maxAttachmentSize)}`
    const total = composerAttachments.value.reduce((sum, item) => sum + item.size, 0) + attachment.size
    if (total > maxAttachmentTotalSize) return `单次附件总大小不能超过 ${formatFileSize(maxAttachmentTotalSize)}`
    return undefined
  }

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
      reader.readAsDataURL(file)
    })

  const readInlineAttachment = async (attachment: ChatAttachment): Promise<void> => {
    attachment.status = 'uploading'
    attachment.progress = 0
    try {
      const file = attachment.rawFile
      if (!file) throw new Error('附件已失效，请重新选择')
      if (DIRECT_IMAGE_EXTENSIONS.has(fileExtension(file.name))) {
        attachment.dataUrl = await readFileAsDataUrl(file)
      } else {
        const text = await file.text()
        if (text.length > DIRECT_TEXT_LIMIT) {
          throw new Error(`附件 ${attachment.name} 超过 ${DIRECT_TEXT_LIMIT} 字符，请拆分后再发送`)
        }
        attachment.textContent = text
      }
      attachment.progress = 100
      attachment.status = 'ready'
    } catch (error) {
      attachment.status = 'failed'
      notify('error', error instanceof Error ? error.message : `附件 ${attachment.name} 读取失败`)
    }
  }

  const uploadAttachment = async (attachment: ChatAttachment): Promise<void> => {
    attachment.status = 'uploading'
    attachment.progress = 0
    try {
      const uploaded = await aiAgentApi.uploadAttachment(
        attachment.rawFile as File,
        (progress) => {
          attachment.progress = progress
        },
        options.uploadUrl,
      )
      attachment.id = uploaded.id
      attachment.fileId = uploaded.id
      attachment.name = uploaded.name || attachment.name
      attachment.type = uploaded.type || attachment.type
      attachment.size = uploaded.size || attachment.size
      attachment.progress = 100
      attachment.status = 'ready'
    } catch (error) {
      attachment.status = 'failed'
      notify('error', error instanceof Error ? error.message : `附件 ${attachment.name} 上传失败`)
    }
  }

  const addFiles = (files: FileList | File[]): void => {
    for (const file of Array.from(files)) {
      if (isDirect && !DIRECT_ATTACHMENT_EXTENSIONS.includes(fileExtension(file.name))) {
        notify('error', `直连模式仅支持文本、CSV、JSON、Markdown 与图片附件：${file.name}`)
        continue
      }
      const attachment: ChatAttachment = {
        localId: nextLocalId('attachment'),
        name: file.name,
        size: file.size,
        type: file.type,
        rawFile: file,
        status: 'uploading',
        progress: 0,
      }
      const error = validateAttachment(attachment)
      if (error) {
        notify('error', error)
        continue
      }
      composerAttachments.value.push(attachment)
      void (isDirect ? readInlineAttachment(attachment) : uploadAttachment(attachment))
    }
  }

  const removeAttachment = (localId?: string): void => {
    composerAttachments.value = composerAttachments.value.filter((item) => item.localId !== localId)
  }

  const retryAttachment = (localId?: string): void => {
    const attachment = composerAttachments.value.find((item) => item.localId === localId)
    if (attachment && attachment.status !== 'uploading') {
      void (isDirect ? readInlineAttachment(attachment) : uploadAttachment(attachment))
    }
  }

  const removeQueuedPrompt = (runId: string): void => {
    promptQueue.value = promptQueue.value.filter((item) => item.runId !== runId)
  }

  const confirmWriteOperation = async (
    message: ChatMessage,
    tables: Array<{ key: string; rows: Array<Record<string, unknown>> }>,
  ): Promise<void> => {
    const review = message.structuredOutput
    if (!review?.confirmationRequired) {
      notify('warning', '当前写操作无需再次确认')
      return
    }
    message.writeExecuting = true
    message.status = '执行中'
    try {
      const result = await aiAgentApi.executeWriteOperation(
        { reviewId: review.reviewId, operationType: review.operationType, tables },
        options.basePath,
      )
      if (result.status === 'input_required') {
        message.structuredOutput = { ...review, issues: result.issues || [] }
        message.status = '等待确认'
        notify('warning', result.message || '仍有字段需要确认')
        return
      }
      message.structuredOutput = { ...review, phase: 'executed', confirmationRequired: false, issues: [] }
      message.status = result.status === 'unchanged' ? '无需变更' : '已执行'
      notify('success', result.message || '写操作已执行')
    } catch (error) {
      message.status = '执行失败'
      notify('error', error instanceof Error ? error.message : '写操作执行失败')
    } finally {
      message.writeExecuting = false
    }
  }

  const applySettings = (next: AgentSettings): void => {
    const baseChanged =
      normalizeResponsesBaseUrl(next.baseUrl) !== normalizeResponsesBaseUrl(settings.baseUrl)
    Object.assign(settings, next)
    saveAgentSettings(storageKey, { ...settings })
    if (next.model) selectedModel.value = next.model
    modelOptions.value = settings.model ? [{ name: settings.model }] : []
    if (!baseChanged) return
    activeConversationId.value = undefined
    pendingConversationIds.value = new Set()
    messages.value = [defaultAssistantMessage(assistantName)]
    conversations.value = []
    conversationPageNo.value = 0
    conversationTotal.value = 0
    void loadConversationPage(true)
  }

  const handleModelCommand = (value: string): void => {
    if (typeof value !== 'string') return
    selectedModel.value = value
    if (isDirect) {
      settings.model = value.trim()
      saveAgentSettings(storageKey, { ...settings })
    }
  }

  onBeforeUnmount(() => {
    streamController?.abort()
    if (conversationRefreshTimer) window.clearTimeout(conversationRefreshTimer)
  })

  return {
    // state
    streaming,
    prompt,
    messages,
    conversations,
    activeConversationId,
    conversationLoading,
    conversationTotal,
    deletingConversationId,
    conversationHasMore,
    promptQueue,
    composerAttachments,
    selectedModel,
    modelOptions,
    modelLoading,
    knowledgeMode,
    thinkingIntensityOptions,
    selectedThinkingIntensity,
    // transport & settings
    transport,
    isDirect,
    settings,
    endpointConfigured,
    effectiveModel,
    // derived
    canSend,
    queuedCount,
    queueStatusText,
    selectedModelLabel,
    selectedModelInfo,
    modelContextWindowTokens,
    contextWindowLabel,
    contextWindowTitle,
    selectedThinkingIntensityLabel,
    requestThinkingIntensity,
    attachmentAccept,
    // actions
    initialize,
    loadConversations,
    loadConversationPage,
    selectConversation,
    startNewConversation,
    deleteConversation,
    enqueuePrompt,
    removeQueuedPrompt,
    processQueue,
    stopGeneration,
    addFiles,
    removeAttachment,
    retryAttachment,
    confirmWriteOperation,
    handleModelCommand,
    applySettings,
    formatConversationTitle,
    formatConversationTime,
    formatSceneName,
    formatFileSize,
    formatTokenCount,
  }
}

export type AiAgentChatController = ReturnType<typeof useAiAgentChat>
