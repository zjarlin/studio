import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface NotifyTemplateVO {
  id?: number
  name: string
  nickname: string
  code: string
  content: string
  type?: number
  params: string[]
  status: number
  remark: string
}

export interface NotifySendReqVO {
  userId: number | null
  templateCode: string
  templateParams: Record<string, unknown>
}

export abstract class NotifyTemplateService {
  abstract getNotifyTemplatePage(params: PageQuery): Promise<PageResult<NotifyTemplateVO>>
  abstract getNotifyTemplate(id: number): Promise<NotifyTemplateVO>
  abstract createNotifyTemplate(data: NotifyTemplateVO): Promise<unknown>
  abstract updateNotifyTemplate(data: NotifyTemplateVO): Promise<unknown>
  abstract deleteNotifyTemplate(id: number): Promise<unknown>
  abstract deleteNotifyTemplateList(ids: number[]): Promise<unknown>
  abstract sendNotify(data: NotifySendReqVO): Promise<unknown>
}
