/** 复合图元标识派生；实现在 symbol-code.mjs。 */

/** 项目图元标识的固定前缀。 */
export declare const COMPOSITION_PREFIX: 'custom_'
/** 前缀之后允许的最大长度（`SYMBOL_CODE` 的 80 位减前缀）。 */
export declare const COMPOSITION_BODY_MAX: number

/** 名称 → 不与既有项目图元冲突的 `custom_*` 标识；转写不出字母数字时只返回前缀。 */
export declare function compositionCodeFromName(name: unknown, taken: Iterable<string> | undefined): string

/** 派生结果是否可用（前缀之后还有内容）。 */
export declare function isCompositionCode(code: unknown): boolean
