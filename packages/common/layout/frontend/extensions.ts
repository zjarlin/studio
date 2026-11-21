import type { App, Component, InjectionKey } from 'vue'
import { Context, Service, type Plugin } from '@deepseek-ai/cordis'
import type { NavigationItem, NavigationMove } from '@ui-kit/components/NavigationMenu'

/** 顶栏扩展点。业务包通过这个 token 注入自己的顶栏组件。 */
export const LAYOUT_HEADER_SLOT = Symbol.for('zjarlin.layout.header')

/** 侧栏右键管理扩展点。业务包通过这个 token 注入菜单管理层。 */
export const LAYOUT_SIDEBAR_MENU_ADMIN_SLOT = Symbol.for('zjarlin.layout.sidebar-menu-admin')

/** 侧栏排序扩展点。业务包通过这个 token 注入排序工厂。 */
export const LAYOUT_SIDEBAR_MENU_SORT_SLOT = Symbol.for('zjarlin.layout.sidebar-menu-sort')

/** 设置中心扩展点。插件通过这个 token 贡献自己的设置页签。 */
export const LAYOUT_SETTINGS_SLOT = Symbol.for('zjarlin.layout.settings')

/** Vue 组件读取布局注册表的注入键。 */
export const LAYOUT_REGISTRY_KEY: InjectionKey<LayoutRegistry> = Symbol.for('zjarlin.layout.registry')

export interface LayoutHeaderContribution {
  readonly id: string
  readonly component: Component
  readonly order?: number
  readonly className?: string
}

export interface LayoutSidebarMenuAdminContribution {
  readonly id: string
  readonly component: Component
}

export interface LayoutSidebarMenuSortContribution {
  readonly id: string
  readonly create: (onSaved: () => void | Promise<void>) => SidebarMenuSort
}

export interface SidebarMenuSort {
  readonly canDrag: (item: NavigationItem) => boolean
  readonly canDrop: (move: NavigationMove) => boolean
  readonly move: (move: NavigationMove) => void | Promise<void>
}

/**
 * 设置中心的页签贡献。
 *
 * 这里只描述「页签如何出现」；插件配置的默认值、归一化与命名空间由
 * `@zjarlin/config-center/shared` 的 `CustomConfig<T>` 描述。拆开两种类型是为了
 * 避免业务包既导入同名接口又导入了另一个同名接口时，只能靠来源路径猜语义。
 */
export interface SettingsTabContribution {
  readonly id: string
  readonly title: string
  readonly description?: string
  /** 登录前也允许展示。没有显式声明的业务设置仅在登录后的抽屉中出现。 */
  readonly public?: boolean
  readonly order?: number
  readonly component: Component
}

export type LayoutSlot =
  | typeof LAYOUT_HEADER_SLOT
  | typeof LAYOUT_SIDEBAR_MENU_ADMIN_SLOT
  | typeof LAYOUT_SIDEBAR_MENU_SORT_SLOT
  | typeof LAYOUT_SETTINGS_SLOT

export type LayoutContribution =
  | LayoutHeaderContribution
  | LayoutSidebarMenuAdminContribution
  | LayoutSidebarMenuSortContribution
  | SettingsTabContribution

/**
 * Cordis 服务：布局本身只提供注册表，业务包通过 Fiber 注册扩展。
 * 注册动作挂在调用方 Fiber 上，插件卸载后条目会自动回收。
 */
export class LayoutRegistry extends Service {
  static provide = 'layout'

  private readonly slots = new Map<LayoutSlot, LayoutSlotState>()

  constructor(ctx: Context) {
    super(ctx, 'layout')
  }

  register<T extends LayoutContribution>(owner: Context, slot: LayoutSlot, contribution: T): void {
    const state = this.stateOf(slot)
    if (state.items.some((item) => item.id === contribution.id)) {
      throw new Error(`布局扩展重复注册：${contribution.id}`)
    }
    owner.effect(
      () => {
        state.items = [...state.items, contribution]
        state.trigger()
        return () => {
          state.items = state.items.filter((item) => item !== contribution)
          state.trigger()
        }
      },
      `layout.register(${contribution.id})`,
    )
  }

  getAll<T extends LayoutContribution>(slot: LayoutSlot): readonly T[] {
    return this.stateOf(slot).items as readonly T[]
  }

  /** 给 Vue 订阅注册表变化；返回取消订阅函数。 */
  subscribe(slot: LayoutSlot, listener: () => void): () => void {
    const state = this.stateOf(slot)
    state.listeners.add(listener)
    return () => state.listeners.delete(listener)
  }

  private stateOf(slot: LayoutSlot) {
    let state = this.slots.get(slot)
    if (state === undefined) {
      state = {
        items: [],
        listeners: new Set(),
        trigger() {
          for (const listener of this.listeners) listener()
        },
      }
      this.slots.set(slot, state)
    }
    return state
  }
}

interface LayoutSlotState {
  items: readonly LayoutContribution[]
  readonly listeners: Set<() => void>
  trigger(): void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    layout: LayoutRegistry
  }
}

/** 提供布局注册表的 Cordis 基础插件。 */
export const layoutRuntime: Plugin = {
  name: 'layout/runtime',
  apply(ctx) {
    ctx.plugin(LayoutRegistry)
  },
}

/** 将布局扩展注册到当前 Cordis Fiber，卸载插件时自动回收。 */
export function registerLayout<T extends LayoutContribution>(
  ctx: Context,
  slot: LayoutSlot,
  contribution: T,
): void {
  ctx.layout.register(ctx, slot, contribution)
}

/** 向设置中心贡献一个页签；卸载插件时由同一个 Fiber 自动回收。 */
export function registerSettingsTab(ctx: Context, config: SettingsTabContribution): void {
  ctx.layout.register(ctx, LAYOUT_SETTINGS_SLOT, config)
}

/** 业务布局插件的最小公共入口类型。 */
export type LayoutPlugin = Plugin

export interface LayoutRuntime {
  readonly context: Context
  readonly registry: LayoutRegistry
  dispose(): Promise<void>
}

/**
 * 创建前端 Cordis 根上下文并把自动发现的布局插件装载进去。
 * 宿主只调用这个通用入口，不感知任何 system 包名。
 */
export async function installLayoutPlugins(
  app: App,
  plugins: readonly LayoutPlugin[],
): Promise<LayoutRuntime> {
  const context = new Context()
  await context.plugin(layoutRuntime)
  const fibers: Array<{ dispose(): Promise<void> }> = []
  for (const plugin of plugins) {
    fibers.push(await context.plugin(plugin))
  }
  const registry = context.get('layout')
  if (!(registry instanceof LayoutRegistry)) {
    throw new Error('布局插件运行时未提供 layout 注册表')
  }
  app.provide(LAYOUT_REGISTRY_KEY, registry)
  return {
    context,
    registry,
    async dispose() {
      for (const fiber of fibers.reverse()) {
        await fiber.dispose()
      }
      await context.fiber.dispose()
    },
  }
}

