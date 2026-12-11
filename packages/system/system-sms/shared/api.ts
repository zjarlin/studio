import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import { SmsChannelService, type SmsChannelVO } from './sms-channel.ts'
import { SmsLogService, type SmsLogVO } from './sms-log.ts'
import { SmsTemplateService, type SendSmsReqVO, type SmsTemplateVO } from './sms-template.ts'

@Single(SmsChannelService)
export class HttpSmsChannelService extends SmsChannelService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSmsChannelPage(params: PageQuery): Promise<PageResult<SmsChannelVO>> {
    return this.request.get<PageResult<SmsChannelVO>>({ url: '/system/sms-channel/page', params })
  }

  getSimpleSmsChannelList(): Promise<SmsChannelVO[]> {
    return this.request.get<SmsChannelVO[]>({ url: '/system/sms-channel/simple-list' })
  }

  getSmsChannel(id: number): Promise<SmsChannelVO> {
    return this.request.get<SmsChannelVO>({ url: '/system/sms-channel/get?id=' + id })
  }

  createSmsChannel(data: SmsChannelVO): Promise<unknown> {
    return this.request.post({ url: '/system/sms-channel/create', data })
  }

  updateSmsChannel(data: SmsChannelVO): Promise<unknown> {
    return this.request.put({ url: '/system/sms-channel/update', data })
  }

  deleteSmsChannel(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/sms-channel/delete?id=' + id })
  }

  deleteSmsChannelList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/sms-channel/delete-list', params: { ids: ids.join(',') } })
  }
}

@Single(SmsTemplateService)
export class HttpSmsTemplateService extends SmsTemplateService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSmsTemplatePage(params: PageQuery): Promise<PageResult<SmsTemplateVO>> {
    return this.request.get<PageResult<SmsTemplateVO>>({ url: '/system/sms-template/page', params })
  }

  getSmsTemplate(id: number): Promise<SmsTemplateVO> {
    return this.request.get<SmsTemplateVO>({ url: '/system/sms-template/get?id=' + id })
  }

  createSmsTemplate(data: SmsTemplateVO): Promise<unknown> {
    return this.request.post({ url: '/system/sms-template/create', data })
  }

  updateSmsTemplate(data: SmsTemplateVO): Promise<unknown> {
    return this.request.put({ url: '/system/sms-template/update', data })
  }

  deleteSmsTemplate(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/sms-template/delete?id=' + id })
  }

  deleteSmsTemplateList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/sms-template/delete-list', params: { ids: ids.join(',') } })
  }

  exportSmsTemplate(params: Record<string, unknown>): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/sms-template/export-excel', params })
  }

  sendSms(data: SendSmsReqVO): Promise<unknown> {
    return this.request.post({ url: '/system/sms-template/send-sms', data })
  }
}

@Single(SmsLogService)
export class HttpSmsLogService extends SmsLogService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSmsLogPage(params: PageQuery): Promise<PageResult<SmsLogVO>> {
    return this.request.get<PageResult<SmsLogVO>>({ url: '/system/sms-log/page', params })
  }

  exportSmsLog(params: Record<string, unknown>): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/sms-log/export-excel', params })
  }
}
