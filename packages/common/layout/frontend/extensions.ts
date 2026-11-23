import {
  onScopeDispose,
  shallowRef,
  type Component,
  type ComputedRef,
  type InjectionKey,
} from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { Context, Service, type Plugin } from '@deepseek-ai/cordis'
import type { NavigationItem, NavigationMove } from '@ui-kit/components/NavigationMenu'

/** 顶栏扩展点。业务包通过这个 token 注入自己的顶栏组件。 */
export const LAYOUT_HEADER_SLOT = Symbol.for('zjarlin.layout.header')

/** 移动业务壳私有的顶栏和底部操作区，不复用管理后台的入口。 */
export const MOBILE_HEADER_SLOT = Symbol.for('zjarlin.layout.mobile-header')
export const MOBILE_FOOTER_SLOT = Symbol.for('zjarlin.layout.mobile-footer')

/**
 * 移动壳的导航区（可选）。默认空着 —— 现场页多数只有一个任务；要挂导航条就在这里注册。
 *
 * 注册的组件若需要菜单数据，inject `MENU_ITEMS`（后台侧栏读的同一份），
 * 所以显隐只有一个判据：后端行的 `visible`（源码 `v-meta.hidden`）。移动端想少一个入口，
 * 是「不注册这个导航条」或「注册时不渲染那个条目」，而不是给菜单行加一个只有一端认识的
 * 字段 —— 那会让同一行在两端有两种含义。
 */
export const MOBILE_NAV_SLOT = Symbol.for('zjarlin.layout.mobile-nav')

/**
 * 两个壳共用的菜单项（导航树 → `NavigationItem[]`）。
 *
 * 由 `SessionLayout` 算**一次**再注入：后台侧栏与移动端的任何导航条都读这同一个计算值，
 * 于是「菜单怎么遍历、哪些算可见」在整份应用里只有一份实现。
 *
 * 这就是为什么移动端不存在自己的显隐规则：显隐的唯一判据是后端菜单行的 `visible`
 * （源码里 `v-meta` 的 `hidden`），`AdminLayout` 与移动壳都只是消费者。
 */
export const MENU_ITEMS: InjectionKey<ComputedRef<NavigationItem[]>> =
  Symbol.for('zjarlin.layout.menu-items')

/** 侧栏右键管理扩展点。业务包通过这个 token 注入菜单管理层。 */
export const LAYOUT_SIDEBAR_MENU_ADMIN_SLOT = Symbol.for('zjarlin.layout.sidebar-menu-admin')

/** 侧栏排序扩展点。业务包通过这个 token 注入排序工厂。 */
export const LAYOUT_SIDEBAR_MENU_SORT_SLOT = Symbol.for('zjarlin.layout.sidebar-menu-sort')

/** 设置中心扩展点。插件通过这个 token 贡献自己的设置页签。 */
export const LAYOUT_SETTINGS_SLOT = Symbol.for('zjarlin.layout.settings')

/** Vue 组件读取布局注册表的注入键。 */
export const LAYOUT_REGISTRY_KEY: InjectionKey<LayoutRegistry> = Symbol.for('zjarlin.layout.registry')
export const OPEN_SETTINGS: InjectionKey<(tab?: string) => void> = Symbol.for('zjarlin.layout.open-settings')

export interface LayoutHeaderContribution {
  readonly id: string
  readonly component: Component
  readonly order?: number
  readonly className?: string
}

export interface MobileLayoutContribution extends LayoutHeaderContribution {
  readonly visible?: (route: RouteLocationNormalizedLoaded) => boolean
}

declare module 'vue' {
  interface ComponentCustomOptions {
    /** 路由页面通过 defineOptions 选壳，默认是管理后台。 */
    layout?: 'admin' | 'mobile'
  }
}

export interface LayoutSidebarMenuAdminContribution {
  readonly id: string
  readonly component: Component
}

export interface LayoutSidebarMenuSortContribution {
  readonly id: string
  readonly create: (onSaved: () => void | Promise<void>) => SidebarMenuSort
}

/** 侧栏菜单管理组件的公开句柄：宿主右键菜单调它打开「编辑这条菜单」。 */
export interface SidebarMenuAdminHandle {
  open: (item: NavigationItem, event: MouseEvent) => void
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
  readonly visible?: () => boolean
  readonly managesOwnSave?: boolean
  readonly order?: number
  readonly component: Component
}

export type LayoutSlot = keyof SlotEntries

export type LayoutContribution = SlotEntries[LayoutSlot]

interface SlotEntries {
  [LAYOUT_HEADER_SLOT]: LayoutHeaderContribution
  [MOBILE_HEADER_SLOT]: MobileLayoutContribution
  [MOBILE_NAV_SLOT]: MobileLayoutContribution
  [MOBILE_FOOTER_SLOT]: MobileLayoutContribution
  [LAYOUT_SETTINGS_SLOT]: SettingsTabContribution
  [LAYOUT_SIDEBAR_MENU_ADMIN_SLOT]: LayoutSidebarMenuAdminContribution
  [LAYOUT_SIDEBAR_MENU_SORT_SLOT]: LayoutSidebarMenuSortContribution
}

/** 用不可变快照桥接 Cordis 生命周期，不把组件定义转成深层响应式代理。 */
export function useLayoutSlot<K extends LayoutSlot>(registry: LayoutRegistry | undefined, slot: K) {
  const read = () => registry?.getAll<SlotEntries[K]>(slot) ?? []
  const entries = shallowRef(read())
  if (registry) {
    onScopeDispose(registry.subscribe(slot, () => { entries.value = read() }))
  }
  return entries
}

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

  /** 从插件的 ctx.layout 调用时，Cordis 将 this.ctx 绑定到调用方 Fiber。 */
  register<K extends LayoutSlot>(slot: K, contribution: SlotEntries[K]): void {
    const state = this.stateOf(slot)
    if (state.items.some((item) => item.id === contribution.id)) {
      throw new Error(`布局扩展重复注册：${contribution.id}`)
    }
    this.ctx.effect(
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

/** 业务布局插件的最小公共入口类型。 */
export type LayoutPlugin = Plugin
