/** `recipient-form-option.mjs` 的类型面。 */
import type { FormOption } from '@zjarlin/runtime-crud-ui/form-option.mjs'

/** 数据字典项里本函数真正读的那两位。 */
export interface StatusOption {
  label: string
  value: string | number
}

export declare function recipientFormOptionOf(
  option: FormOption | null | undefined,
  statusOptions: readonly StatusOption[],
): FormOption
