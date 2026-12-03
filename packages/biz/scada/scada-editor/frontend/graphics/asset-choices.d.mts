/** 资产引用下拉的一项：`missing` 表示这是文档里残留、但资产清单里已找不到的标识。 */
export interface AssetReferenceOption {
  code: string
  name: string
  missing: boolean
}

export function assetReferenceOptions(
  choices: readonly { code?: string; name?: string }[] | undefined,
  current?: string | null
): AssetReferenceOption[]
