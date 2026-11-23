import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主数据字典端口。
 *
 * ## 为什么契约在 `ui-kit/shared` 而不是 `system-dict/shared`
 *
 * 字典读模型的最低使用方是 `@ui-kit/host/dict`（派生 int/str/bool 选项、`DICT_TYPE`
 * 常量表、60 个页面共用的 `getDictLabel`）。契约原本放在 `system-dict/shared`，于是
 * `common/ui-kit → system/system-dict` 成了一条**上行边**，而仓库规则是
 * 「common 不得反向依赖 system」（`studio/packages/README.md`）。实测这条边与另外
 * 四条上行边一起构成 9 包环：plugin-market ↔ ui-kit ↔ system-dict ↔
 * system-permission ↔ system-user ↔ runtime-crud ↔ online-openapi ↔ layout ↔
 * system-post。pnpm 只建软链，所以成环在构建期看不出来，只有包级门禁能拦住。
 *
 * 因此字典端口与 `ui-kit/shared/{http,storage,i18n,router,viewport}` 同层：它们都是
 * 「宿主必须能替换实现」的端口，ui-kit 是这些端口的最低层拥有者。
 * `@zjarlin/system-dict-ui/shared` 仍按原名 re-export，既存 import 逐字不变。
 */
export const HOST_DICT: Token<HostDictPort> = Symbol.for('host:dict')

export interface DictDataType {
  dictType: string
  label: string
  value: string | number | boolean
  colorType: string
  cssClass: string
}

export interface NumberDictDataType extends DictDataType {
  value: number
}

export interface StringDictDataType extends DictDataType {
  value: string
}

export interface HostDictPort {
  /** 读取某个字典类型的原始选项；未加载时返回 undefined。 */
  getDictOptions: (dictType: string) => DictDataType[] | undefined
  /** 读取整份字典表（dictType -> 选项），供需要枚举全部字典类型的表单使用。 */
  getDictMap?: () => Record<string, DictDataType[]> | undefined
  /** 确保字典已加载（命令式调用，等于宿主 `loadDictOptions`）。 */
  loadDictOptions?: () => Promise<void>
  /** 强制刷新字典（宿主可选能力）。 */
  resetDict?: () => Promise<void>
}
