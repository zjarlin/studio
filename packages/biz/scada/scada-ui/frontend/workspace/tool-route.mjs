export function resolveTool(value, workshopTab) {
  if (!value) return {}
  if (value === 'dashboards') return { tool: 'drawing' }
  const tab = value === 'workshop' ? workshopTab : value
  if (tab === 'models') return { tool: 'workshop', tab: 'symbols', symbolView: '3d' }
  if (tab === 'symbols' || tab === 'apis') return { tool: 'workshop', tab }
  return { tool: value }
}
