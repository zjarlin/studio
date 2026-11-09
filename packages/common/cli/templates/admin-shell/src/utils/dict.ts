import { reactive } from 'vue'
// 字典类型编码与派生读模型（int/str/bool/label/obj）的唯一实现在 ui-kit：
// 宿主只维护「当前字典数据」，不再各写一份推导函数。
export {
  DICT_TYPE,
  getBoolDictOptions,
  getDictLabel,
  getDictObj,
  getDictTypes,
  getIntDictOptions,
  getStrDictOptions
} from '@ui-kit/host'
export type {
  DictDataType as HostDictDataType,
  NumberDictDataType as HostNumberDictDataType,
  StringDictDataType as HostStringDictDataType
} from '@ui-kit/host'
import { DICTIONARIES } from '@/features/system-demo/seeds.mjs'
import { parseDictDataList } from '@/features/account/dict.mjs'

export type DictColor = '' | 'primary' | 'success' | 'warning' | 'info' | 'danger'

/**
 * 宿主字典项：`colorType` 收窄成本应用的 Element Plus 色调集合，
 * 与 ui-kit 端口的 `DictDataType` 结构一致（宿主写入时只会是这几个值）。
 */
export interface DictDataType {
  dictType: string
  label: string
  value: string | number | boolean
  colorType: DictColor
  cssClass: string
}

export interface NumberDictDataType extends DictDataType {
  value: number
}

export interface StringDictDataType extends DictDataType {
  value: string
}

const dictionaries = reactive<Record<string, DictDataType[]>>({})

for (const [dictType, options] of Object.entries(DICTIONARIES)) {
  dictionaries[dictType] = options.map(([label, value, colorType]) => ({
    dictType,
    label,
    value,
    colorType: colorType as DictColor,
    cssClass: ''
  }))
}

// 宿主加载真实字典后可以覆盖枚举默认文案。
export const setDictOptions = (dictType: string, options: DictDataType[]) => {
  dictionaries[dictType] = options
}

// API 模式用后端字典覆盖演示枚举；同一字典类型整体替换，避免新旧值混用。
export const setDictMap = (list: unknown): void => {
  for (const [dictType, options] of parseDictDataList(list)) {
    dictionaries[dictType] = options as DictDataType[]
  }
}

/**
 * 确保字典已加载。宿主在布局里拉取字典（`setDictMap`），
 * 页面包在打开表单前调用这里只是等待同一份数据，不维护第二份缓存。
 */
export const loadDictOptions = async (): Promise<void> => {}

// 未加载的类型返回同一个空数组引用：ui-kit 的派生选项按「options 身份」缓存，
// 每次新建 [] 会让缓存永远命中不了，也会让依赖它的 computed 反复失效。
const EMPTY_DICT_OPTIONS: DictDataType[] = []

export const getDictOptions = (dictType: string): DictDataType[] =>
  dictionaries[dictType] ?? EMPTY_DICT_OPTIONS

/** 字典类型的只读响应式视图（页面包按类型枚举字典时读取，不复制字典数据）。 */
export const getDictMap = (): Record<string, DictDataType[]> => dictionaries
