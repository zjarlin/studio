import type { NotifyTemplateVO } from '@zjarlin/system-message-ui/shared'

/**
 * 表单模型 = 契约里可写的列；`params` 不在表单上（模板参数是数组，由发送侧解析），
 * 但读回来的记录里带着它，提交时原样带回。
 */
export interface NotifyTemplateFormModel {
  id?: number
  code: string
  name: string
  content: string
  status: number
  remark: string
  params?: unknown
}

/** 通知模板发送表单：内容预览 + 接收人 + 模板参数。 */
export interface NotifySendFormData {
  content: string
  params: string[]
  userId?: number
  userType: number
  templateCode: string
  templateParams: Record<string, unknown>
}
