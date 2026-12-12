import type { NoticeVO } from '@zjarlin/system-message-ui/shared'

/** 表单模型 = 契约里可写的列；三个时间列的空串在提交前统一删键。 */
export type NoticeFormModel = Omit<NoticeVO, 'id'> & { id?: number }
