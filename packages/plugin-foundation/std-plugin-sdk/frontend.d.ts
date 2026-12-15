import type { PluginContext } from './index.js'
export { definePlugin } from './index.js'
export interface Contribution {
  id: string
  title: string
  icon?: string
  mount(target: HTMLElement): void | (() => void)
}
export declare function registerPage(ctx: PluginContext, page: Contribution): void
export declare function registerSlot(ctx: PluginContext, slot: Contribution & { slot: string }): void
