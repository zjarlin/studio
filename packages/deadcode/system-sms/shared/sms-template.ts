import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface SmsTemplateVO {
  id?: number
  type?: number
  status: number
  code: string
  name: string
  content: string
  remark: string
  apiTemplateId: string
  channelId?: number
  channelCode?: string
  params?: string[]
  createTime?: Date
}

export interface SendSmsReqVO {
  mobile: string
  templateCode: string
  templateParams: Record<string, unknown>
}

export abstract class SmsTemplateService {
  abstract getSmsTemplatePage(params: PageQuery): Promise<PageResult<SmsTemplateVO>>
  abstract getSmsTemplate(id: number): Promise<SmsTemplateVO>
  abstract createSmsTemplate(data: SmsTemplateVO): Promise<unknown>
  abstract updateSmsTemplate(data: SmsTemplateVO): Promise<unknown>
  abstract deleteSmsTemplate(id: number): Promise<unknown>
  abstract deleteSmsTemplateList(ids: number[]): Promise<unknown>
  abstract exportSmsTemplate(params: Record<string, unknown>): Promise<Blob>
  abstract sendSms(data: SendSmsReqVO): Promise<unknown>
}
