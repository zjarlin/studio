// 变量 / 函数资产的标识派生。
//
// 口径与产品 / 设备 / 物模型完全一致：**新建时按名称派生**（中文转拼音 + camelCase），
// 落库后由服务端拒绝修改（`asset-service.ts` 的 `validateIdentity()`：`资产标识与类型不可修改`）。
// 手输标识在这里被取消，因为标识是图纸表达式（`params`）、点表与接口变量按值引用的键 ——
// 落库后改名等于让现场引用静默挂空，而库里没有线索能改回来。
//
// 变量与函数**共用一张命名空间**，而且不止它们两个：服务端 `validateIdentity()` 的撞名判据是
// `asset.kind !== 'SCREEN' && asset.code === code` —— 画面之外的一切（变量、函数、项目图元、
// 脚本、流程、控制逻辑、接口）都在同一个命名空间里。这里照抄那一条，少算一类就会在保存时
// 撞成 409「变量或函数标识已存在」。
import { uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/**
 * 变量 / 函数标识的长度上限。
 *
 * 取后端 `PLAIN_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/` 的那 80 —— 不能用
 * `ui-foundation` 默认的 128（那是物模型键的上限），否则一个长中文名会派生出
 * 81 位的标识，在表单里看着正常、保存时被后端判「资产标识需使用字母、数字和下划线」。
 */
const ASSET_CODE_MAX_LENGTH = 80

/**
 * 变量 / 函数共用命名空间里已被占用的标识。
 *
 * `assets` 是 `GET /state` 返回的全量资产（含画面与图元）：这里只挑变量与函数，
 * 与后端 `validateIdentity()` 的 `asset.kind !== 'SCREEN' && asset.code === code` 对齐。
 */
export function sharedAssetCodes(assets) {
  const codes = new Set()
  for (const asset of assets ?? []) {
    if (!asset || asset.kind === 'SCREEN') continue
    const code = typeof asset.code === 'string' ? asset.code : ''
    if (code !== '') codes.add(code)
  }
  return codes
}

/**
 * 名称 → 标识。`三相电表` → `sanXiangDianBiao`，重名依次加 `2`、`3`…
 *
 * 名称里没有可转写的字母数字时返回空串：调用方报「请填写名称」，不编 `untitled`。
 */
export function assetCodeFromName(name, taken) {
  return uniqueIdentifier(
    identifierFromName(name, ASSET_CODE_MAX_LENGTH),
    taken ?? [],
    ASSET_CODE_MAX_LENGTH
  )
}
