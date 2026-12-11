import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface NotifyMessageVO {
  id: number
  user?: { id: number; username?: string; nickname?: string }
  type: string
  sourceType?: string
  sourceId?: number
  sourceName: string
  topText?: string
  urgentStatus?: string
  urgentStatusText?: string
  urgentStatusColor?: string
  title: string
  content: string
  timeText: string
  footerText?: string
  params?: Record<string, string>
  readStatus: boolean
  readTime: Date
  createTime: Date
}

export const NOTIFY_MESSAGE_TYPE_LABELS: Record<string, string> = {
  dispatch: '调度信息',
  maintenance: '保养信息',
  repair: '维修信息',
  notice: '通知',
  announcement: '公告'
}

export const NOTIFY_MESSAGE_TYPE_OPTIONS = Object.entries(NOTIFY_MESSAGE_TYPE_LABELS).map(
  ([value, label]) => ({ value, label })
)

export const getNotifyMessageTypeLabel = (type?: string) => {
  if (!type) return '-'
  return NOTIFY_MESSAGE_TYPE_LABELS[type] ?? type
}

export abstract class NotifyMessageService {
  abstract getNotifyMessagePage(params: PageQuery): Promise<PageResult<NotifyMessageVO>>
  abstract getNotifyMessage(id: number): Promise<NotifyMessageVO>
  abstract getMyNotifyMessagePage(params: PageQuery): Promise<PageResult<NotifyMessageVO>>
  abstract updateNotifyMessageRead(ids: number | number[]): Promise<unknown>
  abstract updateAllNotifyMessageRead(): Promise<unknown>
  abstract getUnreadNotifyMessageList(): Promise<NotifyMessageVO[]>
  abstract getUnreadNotifyMessageCount(): Promise<number>
  abstract getNotifyMessageTypeLabel(type?: string): string
}
