import type { SmsTemplateVO } from '@zjarlin/system-sms-ui/shared'

/** 表单模型 = 契约里可写的列；`id` / `createTime` / `channelCode` 由后端补。 */
export type SmsTemplateFormModel = Omit<SmsTemplateVO, 'id' | 'createTime' | 'channelCode'> & {
  id?: SmsTemplateVO['id']
  createTime?: SmsTemplateVO['createTime']
  channelCode?: SmsTemplateVO['channelCode']
}

/** 发送短信表单：内容预览 + 手机号 + 模板参数。 */
export interface SmsSendFormData {
  content: string
  params: string[]
  mobile: string
  templateCode: string
  templateParams: Record<string, unknown>
}
