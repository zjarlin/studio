import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import {
  NoticeService,
  getNoticeLevelLabel,
  getNoticeLevelTagType,
  type NoticeReadStatsVO,
  type NoticeRemindReqVO,
  type NoticeRowVO,
  type NoticeVO
} from './notice.ts'
import {
  NotifyMessageService,
  getNotifyMessageTypeLabel,
  type NotifyMessageVO
} from './notify-message.ts'
import {
  NotifyTemplateService,
  type NotifySendReqVO,
  type NotifyTemplateVO
} from './notify-template.ts'

/** 公告资源的 HTTP 默认实现。 */
@Single(NoticeService)
export class HttpNoticeService extends NoticeService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getNoticePage(params: PageQuery): Promise<PageResult<NoticeRowVO>> {
    return this.request.get<PageResult<NoticeRowVO>>({ url: '/system/notice/page', params })
  }

  getNotice(id: number): Promise<NoticeVO> {
    return this.request.get<NoticeVO>({ url: '/system/notice/get?id=' + id })
  }

  createNotice(data: NoticeVO): Promise<unknown> {
    return this.request.post({ url: '/system/notice/create', data })
  }

  updateNotice(data: NoticeVO): Promise<unknown> {
    return this.request.put({ url: '/system/notice/update', data })
  }

  deleteNotice(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/notice/delete?id=' + id })
  }

  deleteNoticeList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/notice/delete-list', params: { ids: ids.join(',') } })
  }

  pushNotice(id: number): Promise<unknown> {
    return this.request.post({ url: '/system/notice/push?id=' + id })
  }

  getNoticeReadStats(id: number): Promise<NoticeReadStatsVO[]> {
    return this.request.get<NoticeReadStatsVO[]>({ url: '/system/notice/read-stats?id=' + id })
  }

  remindNotice(data: NoticeRemindReqVO): Promise<unknown> {
    return this.request.post({ url: '/system/notice/remind', data })
  }

  getNoticeLevelLabel(level?: string | number | null): string {
    return getNoticeLevelLabel(level)
  }

  getNoticeLevelTagType(level?: string | number | null): string {
    return getNoticeLevelTagType(level)
  }
}

/** 站内信消息的 HTTP 默认实现。 */
@Single(NotifyMessageService)
export class HttpNotifyMessageService extends NotifyMessageService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getNotifyMessagePage(params: PageQuery): Promise<PageResult<NotifyMessageVO>> {
    return this.request.get<PageResult<NotifyMessageVO>>({ url: '/system/notify-message/page', params })
  }

  getNotifyMessage(id: number): Promise<NotifyMessageVO> {
    return this.request.get<NotifyMessageVO>({ url: '/system/notify-message/get?id=' + id })
  }

  getMyNotifyMessagePage(params: PageQuery): Promise<PageResult<NotifyMessageVO>> {
    return this.request.get<PageResult<NotifyMessageVO>>({ url: '/system/notify-message/my-page', params })
  }

  updateNotifyMessageRead(ids: number | number[]): Promise<unknown> {
    const normalizedIds = Array.isArray(ids) ? ids : [ids]
    return this.request.put({ url: '/system/notify-message/update-read', params: { ids: normalizedIds } })
  }

  updateAllNotifyMessageRead(): Promise<unknown> {
    return this.request.put({ url: '/system/notify-message/update-all-read' })
  }

  getUnreadNotifyMessageList(): Promise<NotifyMessageVO[]> {
    return this.request.get<NotifyMessageVO[]>({ url: '/system/notify-message/get-unread-list' })
  }

  getUnreadNotifyMessageCount(): Promise<number> {
    return this.request.get<number>({ url: '/system/notify-message/get-unread-count' })
  }

  getNotifyMessageTypeLabel(type?: string): string {
    return getNotifyMessageTypeLabel(type)
  }
}

/** 站内信模板的 HTTP 默认实现。 */
@Single(NotifyTemplateService)
export class HttpNotifyTemplateService extends NotifyTemplateService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getNotifyTemplatePage(params: PageQuery): Promise<PageResult<NotifyTemplateVO>> {
    return this.request.get<PageResult<NotifyTemplateVO>>({ url: '/system/notify-template/page', params })
  }

  getNotifyTemplate(id: number): Promise<NotifyTemplateVO> {
    return this.request.get<NotifyTemplateVO>({ url: '/system/notify-template/get?id=' + id })
  }

  createNotifyTemplate(data: NotifyTemplateVO): Promise<unknown> {
    return this.request.post({ url: '/system/notify-template/create', data })
  }

  updateNotifyTemplate(data: NotifyTemplateVO): Promise<unknown> {
    return this.request.put({ url: '/system/notify-template/update', data })
  }

  deleteNotifyTemplate(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/notify-template/delete?id=' + id })
  }

  deleteNotifyTemplateList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/notify-template/delete-list', params: { ids: ids.join(',') } })
  }

  sendNotify(data: NotifySendReqVO): Promise<unknown> {
    return this.request.post({ url: '/system/notify-template/send-notify', data })
  }
}
