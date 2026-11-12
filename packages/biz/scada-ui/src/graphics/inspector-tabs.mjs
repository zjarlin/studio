// 属性面板的页签集合：面板与导航组件共用这一份顺序，避免两处各写一份列表。
// 顺序即语义顺序（先看外观，再看行为，最后看数据），不得按字母重排。
export const INSPECTOR_TABS = [
  'capabilities',
  'basic',
  'geometry',
  'color',
  'decoration',
  'motion',
  'interaction',
  'data'
]

export const DEFAULT_INSPECTOR_TAB = 'basic'

/** 工具条「属性」按动作指定页签：未知值一律回落到常规页，不留下空面板。 */
export function normalizeInspectorTab(value) {
  return INSPECTOR_TABS.includes(value) ? value : DEFAULT_INSPECTOR_TAB
}
