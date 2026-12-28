import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface SmsChannelVO {
  id: number
  code: string
  status: number
  signature: string
  remark: string
  apiKey: string
  apiSecret: string
  callbackUrl: string
  createTime: Date
}

export abstract class SmsChannelService {
  abstract getSmsChannelPage(params: PageQuery): Promise<PageResult<SmsChannelVO>>
  abstract getSimpleSmsChannelList(): Promise<SmsChannelVO[]>
  abstract getSmsChannel(id: number): Promise<SmsChannelVO>
  abstract createSmsChannel(data: SmsChannelVO): Promise<unknown>
  abstract updateSmsChannel(data: SmsChannelVO): Promise<unknown>
  abstract deleteSmsChannel(id: number): Promise<unknown>
  abstract deleteSmsChannelList(ids: number[]): Promise<unknown>
}
