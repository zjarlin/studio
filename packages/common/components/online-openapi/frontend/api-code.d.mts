/** 接口资产标识派生；实现在 api-code.mjs。 */

/** 接口标识的长度上限（后端 `PLAIN_CODE` 的 80 位）。 */
export declare const API_CODE_MAX_LENGTH: number

/** 名称 → 与既有接口不冲突的标识；转写不出字母数字时返回空串。 */
export declare function apiCodeFromName(name: unknown, taken: Iterable<string> | undefined): string
