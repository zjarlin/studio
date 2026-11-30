/** 变量 / 函数资产的标识派生；实现在 asset-key.mjs。 */

/** 变量与函数共用命名空间里已被占用的标识（画面与图元不参与）。 */
export declare function sharedAssetCodes(
    assets: readonly { readonly kind?: string; readonly code?: string }[] | undefined
): Set<string>

/** 名称 → 与既有标识不冲突的标识；名称转写不出字母数字时返回空串。 */
export declare function assetCodeFromName(name: unknown, taken: Iterable<string> | undefined): string
