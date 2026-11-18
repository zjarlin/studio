import type {
  ChatOptions,
  Conversation,
  KnowledgeContext,
  ModelOption,
  ThinkingOption,
  WriteOperationReview,
} from './types'

export declare const DEFAULT_THINKING_OPTIONS: ThinkingOption[]
export declare function parseStreamPayload(raw: string): Record<string, any> | null
export declare function normalizeModelOptions(payload: unknown): ModelOption[]
export declare function normalizeChatOptions(payload: unknown): ChatOptions
export declare function normalizeConversationPage(payload: unknown): { list: Conversation[]; total: number }
export declare function normalizeAttachments(payload: unknown): Array<{
  id?: string
  name: string
  size: number
  type?: string
}>
export declare function normalizeKnowledgeContext(payload: unknown): KnowledgeContext | undefined
export declare function mergeKnowledgeContext(
  current: KnowledgeContext | undefined,
  incoming: KnowledgeContext | undefined,
): KnowledgeContext | undefined
export declare function isWriteOperationReviewPayload(payload: unknown): boolean
export declare function normalizeWriteOperationReviewPayload(payload: unknown): WriteOperationReview | undefined
export declare function normalizeHistoryMessages(payload: unknown): Array<Record<string, any>>
export declare function estimateTextTokens(text: string, charsPerToken?: number): number
export declare function formatTokenCount(value: number): string
export declare function formatFileSize(size: number): string
export declare function buildClientContextJson(input: {
  pageContext?: Record<string, unknown>
  scene?: string
  placement?: string
  knowledgeMode?: boolean
}): string | undefined
