import { getDictMap } from '@/utils/dict'

/**
 * 字典存储的宿主实现。
 *
 * 字典真值只有一份：`@/utils/dict` 里的 reactive 表（演示种子 + 后端覆盖）。
 * 复用页面包（studio/packages/*）只读 `getDictMap`，不维护第二份字典缓存。
 */
export const useDictStore = () => ({
  get getDictMap(): Record<string, unknown> {
    return getDictMap()
  },
  get getIsSetDict(): boolean {
    return Object.keys(getDictMap()).length > 0
  }
})

export const useDictStoreWithOut = () => useDictStore()
