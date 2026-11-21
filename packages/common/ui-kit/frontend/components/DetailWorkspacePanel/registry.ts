import { defineAsyncComponent, type Component } from 'vue'

export interface WorkspaceOwner { modelCode: string; id: string | number }
const panels = new Map<string, { component: Component; props: Record<string, unknown> }>()

export function registerWorkspacePanel(key: string, loader: () => Promise<{ default: Component }>, props: Record<string, unknown> = {}) {
  if (panels.has(key)) throw new Error(`详情面板已注册：${key}`)
  const entry = { component: defineAsyncComponent(loader), props }
  panels.set(key, entry)
  return () => {
    if (panels.get(key) === entry) panels.delete(key)
  }
}

export const resolveWorkspacePanel = (key: string) => panels.get(key)
