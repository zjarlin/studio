/** `form-option.mjs` 的类型面：只描述本包真正读写的形状。 */
export type FormOption = Record<string, unknown> & {
  column?: readonly Record<string, unknown>[]
  option?: { column?: readonly Record<string, unknown>[] }
}

export type FormRow = Record<string, unknown>

export declare function formTableOptionOf(
  option: FormOption | null | undefined,
  mode: 'create' | 'update',
): Record<string, unknown>

export declare function withColumnPatch(
  option: FormOption | null | undefined,
  prop: string,
  patch: Record<string, unknown>,
): FormOption

export declare function withRules(
  option: FormOption | null | undefined,
  prop: string,
  rules: readonly Record<string, unknown>[],
): FormOption

export declare function columnsOf(
  option: FormOption | null | undefined,
): readonly Record<string, unknown>[]

/**
 * 真正会触发整列替换的插槽名（Avue 读 `$slots[column.prop]`）。
 *
 * `<prop>-type` 不算：那是内置控件的默认插槽，数字列会把它丢掉。
 */
export declare function columnSlotNamesOf(
  option: FormOption | null | undefined,
  slotNames: readonly string[],
): readonly string[]
