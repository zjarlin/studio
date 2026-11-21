import type { SystemPageParam, SystemTransport } from '../../../transport.ts'

export interface NotifyMessageVO {
  id: number
  user?: {
    id: number
    username?: string
    nickname?: string
  }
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
  if (!type) {
    return '-'
  }
  return NOTIFY_MESSAGE_TYPE_LABELS[type] ?? type
}

// 查询站内信消息列表

// 查询站内信消息详情

// 获得我的站内信分页

// 批量标记已读

// 标记所有站内信为已读

// 获取当前用户的最新站内信列表

// 获得当前用户的未读站内信数量

/**
 * createNotifyMessageApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createNotifyMessageApi(transport: SystemTransport) {
  const request = transport

  const getNotifyMessagePage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/notify-message/page', params })
  }

  const getNotifyMessage = async (id: number) => {
    return await request.get({ url: '/system/notify-message/get?id=' + id })
  }

  const getMyNotifyMessagePage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/notify-message/my-page', params })
  }

  const updateNotifyMessageRead = async (ids: number | number[]) => {
    const normalizedIds = Array.isArray(ids) ? ids : [ids]
    return await request.put({
      url: '/system/notify-message/update-read',
      params: { ids: normalizedIds }
    })
  }

  const updateAllNotifyMessageRead = async () => {
    return await request.put({ url: '/system/notify-message/update-all-read' })
  }

  const getUnreadNotifyMessageList = async () => {
    return await request.get({ url: '/system/notify-message/get-unread-list' })
  }

  const getUnreadNotifyMessageCount = async () => {
    return await request.get({ url: '/system/notify-message/get-unread-count' })
  }

  return {
    getNotifyMessagePage,
    getNotifyMessage,
    getMyNotifyMessagePage,
    updateNotifyMessageRead,
    updateAllNotifyMessageRead,
    getUnreadNotifyMessageList,
    getUnreadNotifyMessageCount,
    getNotifyMessageTypeLabel,
  }
}
