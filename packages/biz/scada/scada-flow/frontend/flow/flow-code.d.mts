/** 流程标识派生；实现在 flow-code.mjs。 */

/** 流程标识的长度上限（后端 `PLAIN_CODE` 的 80 位）。 */
export declare const FLOW_CODE_MAX_LENGTH: number

/** 名称 → 与既有流程不冲突的标识；转写不出字母数字时返回空串。 */
export declare function flowCodeFromName(name: unknown, taken: Iterable<string> | undefined): string
