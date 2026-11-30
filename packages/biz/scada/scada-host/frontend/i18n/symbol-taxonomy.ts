// 图元分类 / 设备族的**展示名**：词典在 `scada-kernel`，词条在本包，
// 这里只把两者接到当前 locale 上。
//
// 为什么需要这一层：`symbol-taxonomy.mjs` 是纯数据（零 Vue、零 i18n），它给的是
// 默认中文；宿主换语言时要在查表之后覆盖。三个消费方（画布调色板、图元工坊、
// 工作台分栏）都依赖本包，所以接线只写这一处，不各写一遍 `te()`。
//
// 优先级：当前语言的词条 → 词典默认中文 → 原始键。原始键是刻意的兜底 ——
// 用户可以在图元编辑器里把分类改成任意字符串（`maxlength: 40`），那种分类没有
// 词典可查，显示原文比显示「未知分类」有用。
import {
  categoryLabel as dictionaryCategoryLabel,
  equipmentLabel as dictionaryEquipmentLabel
} from '@scada-kernel/graphics/symbol-taxonomy.mjs'
import { useI18n } from '../host/i18n'

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** 分类 / 设备族的展示名函数；在组件 `setup()` 里调用一次。 */
export function useSymbolTaxonomy() {
  const { t, te } = useI18n()
  const message = (key: string) => (te(key) ? t(key) : '')

  return {
    categoryLabel: (key: unknown, fallback = '') => {
      const value = text(key)
      if (!value) return fallback
      return message(`scada.symbolCategories.${value.toLowerCase()}`) || dictionaryCategoryLabel(value, fallback)
    },
    /** `equipment` 与 `category` 一起决定名字：同一个设备族在不同分类下内容不同。 */
    equipmentLabel: (equipment: unknown, category = '', fallback = '') => {
      const value = text(equipment)
      const categoryKey = text(category).toLowerCase()
      if (!value) return fallback
      // 组合名优先：「treatment/tank」是成套装置，不是储罐。
      const combined = message(`scada.symbolEquipmentGroup.${categoryKey}/${value}`)
      if (combined) return combined
      return dictionaryEquipmentLabel(value, category, message(`scada.symbolEquipment.${value}`) || fallback)
    }
  }
}
