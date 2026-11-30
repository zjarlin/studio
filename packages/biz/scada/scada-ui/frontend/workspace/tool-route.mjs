// 图元工坊、接口库与模型素材共用 tool=workshop，靠 workshopTab 区分；旧的深链接与快照
// 仍可能带 tool=symbols / tool=apis。这里只做纯映射，页面状态与 URL 同步留在 composable。
export const WORKSHOP_TABS = ['symbols', 'apis', 'models']

/** 旧工具名 → 工作台入口 + 页签。 */
const LEGACY = {
  dashboards: { tool: 'drawing' },
  symbols: { tool: 'workshop', tab: 'symbols' },
  apis: { tool: 'workshop', tab: 'apis' },
  models: { tool: 'workshop', tab: 'models' }
}

export function resolveTool(value) {
  if (!value) return {}
  return LEGACY[value] ?? { tool: value }
}

export function isWorkshopTab(value) {
  return WORKSHOP_TABS.includes(value)
}

/** 页签优先级：旧 tool 深链接 > workshopTab 查询参数 > 页面默认页签。 */
export function resolveWorkshopTab(tool, queryTab, initialTab = 'symbols') {
  const resolved = resolveTool(tool)
  if (resolved.tab) return resolved.tab
  return isWorkshopTab(queryTab) ? queryTab : initialTab
}
