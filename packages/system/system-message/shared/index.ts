import type { NoticeVO } from '@ui-kit/system-services/system/notice'

/**
 * 公告表单模型。
 *
 * 与 `NoticeVO` 完全同形：公告的新增/编辑复用同一份字段集，差异只在「哪些字段由页面
 * 初始化」而不是契约本身。名字留着是因为表单弹窗要表达「这是被 `v-model` 直接绑定的
 * 可编辑模型」，而不是后端返回的只读记录。
 */
export type NoticeFormData = NoticeVO
