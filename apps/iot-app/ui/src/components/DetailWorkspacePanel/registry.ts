import { defineAsyncComponent, type Component } from 'vue'

export interface WorkspaceOwner { modelCode: string; id: string | number }
const panels = new Map<string, { component: Component; props: Record<string, unknown> }>()

export function registerWorkspacePanel(key: string, loader: () => Promise<{ default: Component }>, props: Record<string, unknown> = {}) {
  if (panels.has(key)) throw new Error(`详情面板已注册：${key}`)
  panels.set(key, { component: defineAsyncComponent(loader), props })
}

export const resolveWorkspacePanel = (key: string) => panels.get(key)
