import type { NotifyPolicy } from '../../../../../shared/index.ts'

/** 表单草稿：策略本体 + 两个多选字段的本地形态。 */
export type PolicyDraft = NotifyPolicy & { ruleCodes: string[]; groupIds: string[] }
