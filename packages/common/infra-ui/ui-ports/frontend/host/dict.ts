import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_DICT, type DictDataType } from '../../shared/dict.ts'

export type {
  DictDataType,
  HostDictPort,
  HostDictStoreLike,
  NumberDictDataType,
  StringDictDataType
} from '../../shared/dict.ts'

const EMPTY: DictDataType[] = []

/**
 * 读取字典选项；端口缺席（最小宿主 / 独立预览）时返回稳定空数组。
 * 调用发生在渲染期，字典 store 的响应式依赖照常被追踪。
 */
export const getDictOptions = (dictType: string): DictDataType[] =>
  getServiceOptional(HOST_DICT)?.getDictOptions(dictType) ?? EMPTY
