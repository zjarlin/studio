import type { SystemPageParam, SystemTransport } from '../../transport.ts'

/**
 * 通知公告。字段名必须与后端实体一致：
 * 类型是 messageType（notice / announcement），发布状态是 publishStatus（'0' 未发布 / '1' 已发布），
 * 级别 level 是字符串字典值（'0' 普通 / '1' 重要 / '2' 紧急）。
 */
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

/** 列表行：后端分页输出沿用实体字段，同时带出接收范围与已读标记。 */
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

// why 字符串：后端 level 是 system_notice_level 字典的字符串值（'0' / '1' / '2'），
// 传数字会被实体反序列化拒绝，也会让列表标签匹配不到。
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

/** 发布状态选项，与 system_notice_publish_status 字典一致。 */
export const NOTICE_PUBLISH_STATUS_OPTIONS = [
  { label: '未发布', value: '0', tagType: 'info' },
  { label: '已发布', value: '1', tagType: 'success' }
] as const

// 查询公告列表

// 查询公告详情

// 新增公告

// 修改公告

// 删除公告

// 批量删除公告

// 推送公告

// 查询公告阅读统计

// 手动触发重要/紧急公告二次提醒

/**
 * createNoticeApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createNoticeApi(transport: SystemTransport) {
  const request = transport

  const getNoticePage = (params: SystemPageParam): Promise<{ list: NoticeRowVO[]; total: number }> => {
    return request.get({ url: '/system/notice/page', params })
  }

  const getNotice = (id: number) => {
    return request.get({ url: '/system/notice/get?id=' + id })
  }

  const createNotice = (data: NoticeVO) => {
    return request.post({ url: '/system/notice/create', data })
  }

  const updateNotice = (data: NoticeVO) => {
    return request.put({ url: '/system/notice/update', data })
  }

  const deleteNotice = (id: number) => {
    return request.delete({ url: '/system/notice/delete?id=' + id })
  }

  const deleteNoticeList = (ids: number[]) => {
    return request.delete({ url: '/system/notice/delete-list', params: { ids: ids.join(',') } })
  }

  const pushNotice = (id: number) => {
    return request.post({ url: '/system/notice/push?id=' + id })
  }

  const getNoticeReadStats = (id: number): Promise<NoticeReadStatsVO[]> => {
    return request.get({ url: '/system/notice/read-stats?id=' + id })
  }

  const remindNotice = (data: NoticeRemindReqVO) => {
    return request.post({ url: '/system/notice/remind', data })
  }

  return {
    getNoticePage,
    getNotice,
    createNotice,
    updateNotice,
    deleteNotice,
    deleteNoticeList,
    pushNotice,
    getNoticeReadStats,
    remindNotice,
    getNoticeLevelLabel,
    getNoticeLevelTagType,
  }
}
