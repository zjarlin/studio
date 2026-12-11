import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

export interface SmsLogVO {
  id: number | null
  channelId: number | null
  channelCode: string
  templateId: number | null
  templateCode: string
  templateType: number | null
  templateContent: string
  templateParams: Map<string, object> | null
  apiTemplateId: string
  mobile: string
  userId: number | null
  userType: number | null
  sendStatus: number | null
  sendTime: Date | null
  apiSendCode: string
  apiSendMsg: string
  apiRequestId: string
  apiSerialNo: string
  receiveStatus: number | null
  receiveTime: Date | null
  apiReceiveCode: string
  apiReceiveMsg: string
  createTime: Date | null
}

export abstract class SmsLogService {
  abstract getSmsLogPage(params: PageQuery): Promise<PageResult<SmsLogVO>>
  abstract exportSmsLog(params: Record<string, unknown>): Promise<Blob>
}
