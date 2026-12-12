import type { SmsChannelVO } from '@zjarlin/system-sms-ui/shared'

/** 表单模型 = 契约里可写的列；`id` / `createTime` 在新建时没有。 */
export type SmsChannelFormModel = Omit<SmsChannelVO, 'id' | 'createTime'> & {
  id?: SmsChannelVO['id']
  createTime?: SmsChannelVO['createTime']
}
