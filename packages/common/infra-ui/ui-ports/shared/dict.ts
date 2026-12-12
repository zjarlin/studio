import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 数据字典端口契约。
 *
 * 放在 `ui-ports` 是因为 `runtime-crud` 等基础设施包要读字典标签，但不应该
 * 反向依赖 `system-dict-ui` 功能包。字典 store、取数与页面组件仍归 `system-dict-ui`，
 * 它把实现绑定到 {@link HOST_DICT}。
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
  /** 强制刷新（宿主可选能力）。 */
  resetDict?: () => Promise<void>
}

/** 字典 store 的最小读模型：按 store 形状取整份字典表的代码用它。 */
export interface HostDictStoreLike {
  readonly getDictMap: Record<string, DictDataType[]> | undefined
  getDictByType: (dictType: string) => DictDataType[]
  setDictMap: () => Promise<void>
}
