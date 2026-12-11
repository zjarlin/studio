import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 通知公告字段与后端实体一致。 */
export interface NoticeVO {
  id: number | undefined
  title: string
  messageType: string
  publishStatus: string
  content?: string
  level?: string
  publisherDept?: string
  publishedTime?: string | Date
  startTime?: string | Date
  endTime?: string | Date
  roleIds?: number[]
  deptIds?: number[]
  userIds?: number[]
  remark?: string
  tenantId?: number
  creator?: string
  createTime?: Date
}

export interface NoticeRowVO extends NoticeVO {
  unread?: boolean
  updateTime?: string | Date
}

export interface NoticeReadStatsVO {
  userId: number
  userName?: string
  deptName?: string
  read: boolean
  readTime?: string | Date
  readCount: number
}

export interface NoticeRemindReqVO {
  noticeId: number
  userIds?: number[]
  triggerBy?: string
  channel?: string
}

export const NOTICE_LEVEL_OPTIONS = [
  { label: '普通', value: '0', tagType: 'info' },
  { label: '重要', value: '1', tagType: 'warning' },
  { label: '紧急', value: '2', tagType: 'danger' }
] as const

const normalizeNoticeLevel = (level?: string | number | null) =>
  level === undefined || level === null ? '' : String(level)

export const getNoticeLevelLabel = (level?: string | number | null) => {
  const value = normalizeNoticeLevel(level)
  return NOTICE_LEVEL_OPTIONS.find((item) => item.value === value)?.label ?? '普通'
}

export const getNoticeLevelTagType = (level?: string | number | null) => {
  const value = normalizeNoticeLevel(level)
  return NOTICE_LEVEL_OPTIONS.find((item) => item.value === value)?.tagType ?? 'info'
}

export const NOTICE_PUBLISH_STATUS_OPTIONS = [
  { label: '未发布', value: '0', tagType: 'info' },
  { label: '已发布', value: '1', tagType: 'success' }
] as const

/** 公告资源的前端契约。 */
export abstract class NoticeService {
  abstract getNoticePage(params: PageQuery): Promise<PageResult<NoticeRowVO>>
  abstract getNotice(id: number): Promise<NoticeVO>
  abstract createNotice(data: NoticeVO): Promise<unknown>
  abstract updateNotice(data: NoticeVO): Promise<unknown>
  abstract deleteNotice(id: number): Promise<unknown>
  abstract deleteNoticeList(ids: number[]): Promise<unknown>
  abstract pushNotice(id: number): Promise<unknown>
  abstract getNoticeReadStats(id: number): Promise<NoticeReadStatsVO[]>
  abstract remindNotice(data: NoticeRemindReqVO): Promise<unknown>
  abstract getNoticeLevelLabel(level?: string | number | null): string
  abstract getNoticeLevelTagType(level?: string | number | null): string
}

/** 公告表单直接复用线上读模型。 */
export type NoticeFormData = NoticeVO
