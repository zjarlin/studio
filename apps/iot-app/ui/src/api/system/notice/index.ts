import request from '@/config/axios'

export interface NoticeVO {
  id: number | undefined
  title: string
  type: number | undefined
  content: string
  status: number
  publisherDept?: string
  level?: number
  publishedTime?: string | Date
  topExpireTime?: string | Date
  unread?: boolean
  topFlag?: boolean
  roleIds?: number[]
  projectIds?: number[]
  remark?: string
  creator?: string
  createTime?: Date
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
  { label: '普通', value: 0, tagType: 'info' },
  { label: '重要', value: 1, tagType: 'warning' },
  { label: '紧急', value: 2, tagType: 'danger' }
] as const

export const getNoticeLevelLabel = (level?: number) => {
  return NOTICE_LEVEL_OPTIONS.find((item) => item.value === level)?.label ?? '普通'
}

export const getNoticeLevelTagType = (level?: number) => {
  return NOTICE_LEVEL_OPTIONS.find((item) => item.value === level)?.tagType ?? 'info'
}

// 查询公告列表
export const getNoticePage = (params: PageParam) => {
  return request.get({ url: '/system/notice/page', params })
}

// 查询公告详情
export const getNotice = (id: number) => {
  return request.get({ url: '/system/notice/get?id=' + id })
}

// 新增公告
export const createNotice = (data: NoticeVO) => {
  return request.post({ url: '/system/notice/create', data })
}

// 修改公告
export const updateNotice = (data: NoticeVO) => {
  return request.put({ url: '/system/notice/update', data })
}

// 删除公告
export const deleteNotice = (id: number) => {
  return request.delete({ url: '/system/notice/delete?id=' + id })
}

// 批量删除公告
export const deleteNoticeList = (ids: number[]) => {
  return request.delete({ url: '/system/notice/delete-list', params: { ids: ids.join(',') } })
}

// 推送公告
export const pushNotice = (id: number) => {
  return request.post({ url: '/system/notice/push?id=' + id })
}

// 查询公告阅读统计
export const getNoticeReadStats = (id: number): Promise<NoticeReadStatsVO[]> => {
  return request.get({ url: '/system/notice/read-stats?id=' + id })
}

// 手动触发重要/紧急公告二次提醒
export const remindNotice = (data: NoticeRemindReqVO) => {
  return request.post({ url: '/system/notice/remind', data })
}
