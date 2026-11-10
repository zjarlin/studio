/** AI 助手聊天组件的公共类型。字段命名与后端 `/ai/agent` 契约保持一致。 */

export type ChatRole = 'assistant' | 'user'

/** `backend` 走宿主的 `/ai/agent` 契约；`responses` 由浏览器直连 OpenAI Responses。 */
export type ChatTransport = 'backend' | 'responses'

export type ChatMessageStatus =
  | '发送中'
  | '思考中'
  | '生成中'
  | '已经检索知识库'
  | '已检索知识库'
  | '等待输入'
  | '等待确认'
  | '执行中'
  | '已执行'
  | '无需变更'
  | '执行失败'
  | '已停止'
  | '完成'
  | '暂时无法回答你的问题'
  | string

export interface ChatAttachment {
  /** 服务端文件编号，上传完成后才有值。 */
  id?: string
  fileId?: string
  name: string
  type?: string
  size: number
  /** 本地待上传状态；提交前必须为 ready。 */
  status?: 'uploading' | 'ready' | 'failed'
  progress?: number
  localId?: string
  rawFile?: File
  /** 直连模式下随请求内联的文本内容（文本/CSV/JSON/Markdown）。 */
  textContent?: string
  /** 直连模式下随请求内联的图片 data URL。 */
  dataUrl?: string
}

export interface KnowledgeSegment {
  id: number
  documentId: number
  documentName: string
  content: string
  score?: number
}

export interface KnowledgeRelation {
  id?: string
  subject: string
  predicate: string
  objectValue: string
  context?: string
  confidence?: number
}

export interface KnowledgeContext {
  segments: KnowledgeSegment[]
  graphRelations: KnowledgeRelation[]
  summary?: string
}

export interface ToolEvent {
  id: number
  type: 'tool_started' | 'tool_result' | 'tool_error'
  text: string
}

export interface WriteColumn {
  key: string
  label?: string
  type?: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | string
  editable?: boolean
  required?: boolean
  options?: Array<{ label: string; value: unknown }>
}

export interface WriteTable {
  key: string
  title: string
  columns: WriteColumn[]
  rows: Array<Record<string, unknown>>
  minRows: number
  maxRows: number
  allowAddRows: boolean
  allowDeleteRows: boolean
}

export interface WriteOperationReview {
  reviewId: string
  operationType: string
  title: string
  message: string
  phase: 'review' | 'executed' | string
  confirmationRequired: boolean
  issues: Array<{ tableKey?: string; rowIndex?: number; field?: string; message: string }>
  tables: WriteTable[]
}

export interface ChatMessage {
  id: string | number
  role: ChatRole
  content: string
  status?: ChatMessageStatus
  scene?: string
  attachments?: ChatAttachment[]
  knowledgeContext?: KnowledgeContext
  structuredOutput?: WriteOperationReview
  toolEvents: ToolEvent[]
  writeExecuting?: boolean
  createTime?: string
  /** 仅本地展示（例如开场问候），不进入模型上下文。 */
  localOnly?: boolean
}

export interface Conversation {
  conversationId: string
  title?: string
  createTime: number
  updateTime: number
}

export interface ModelOption {
  name: string
  contextWindowTokens?: number
  defaultModel?: boolean
}

export interface ThinkingOption {
  label: string
  value: string
}

export interface ChatOptions {
  thinkingIntensities: ThinkingOption[]
}

export interface ConversationPage {
  list: Conversation[]
  total: number
}

export interface ChatStreamRequest {
  runId: string
  text: string
  displayText: string
  model?: string
  thinkingIntensity?: string
  conversationId: string
  scene: string
  contextModes: string[]
  clientContextJson?: string
  fileIds: string[]
}

export interface QueuedPrompt {
  runId: string
  text: string
  displayText: string
  clientContextJson?: string
  model?: string
  thinkingIntensity?: string
  scene: string
  contextModes: string[]
  attachments: ChatAttachment[]
  userMessage?: ChatMessage
  assistantMessage?: ChatMessage
}

export interface AiAgentChatApiOptions {
  /** 智能体接口前缀，默认 `/ai/agent`。 */
  basePath?: string
  /** 文件上传地址，默认 `/infra/file/upload`。 */
  uploadUrl?: string
}

/** 直连 Responses 时由设置面板维护的接口配置。 */
export interface AgentSettings {
  baseUrl: string
  apiKey: string
  model: string
}

export interface AiAgentChatProps {
  assistantName?: string
  assistantAvatar?: string
  userAvatar?: string
  appearance?: 'admin' | 'screen'
  scene?: string
  pageContext?: Record<string, unknown>
  maxAttachmentCount?: number
  maxAttachmentSize?: number
  maxAttachmentTotalSize?: number
  attachmentAccept?: string
  transport?: ChatTransport
  baseUrl?: string
  apiKey?: string
  defaultModel?: string
  storageKey?: string
}
