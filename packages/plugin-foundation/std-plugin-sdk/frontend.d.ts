import type { Context } from '@deepseek-ai/cordis'
import type { Router } from 'vue-router'
export { definePlugin } from './index.js'

/**
 * 页面的菜单层级与权限声明，字段与 Studio 的 `v-meta` 对齐。
 *
 * 二进制插件在宿主里运行期注册页面，宿主按这份声明生成与源码页面同形的菜单/权限元数据。
 * 页面名称与图标取 `Contribution.title` / `icon`，这里只描述「挂在哪个菜单下、能不能点、需要什么权限」。
 * 字段与 `@zjarlin/permission-meta/plugin-menus` 的 `PluginPageMenu` 保持同形，两边由各自的测试钉住。
 */
export interface PageMenu {
  /** 父级中文名；数组表示多级目录，例如 ['系统管理', '消息中心']。 */
  parentName?: string | readonly string[]
  /** 父级菜单路径（如 /system）；目录不存在时宿主补一个目录声明。 */
  parent?: string
  /** 页面地址；缺省为父目录路径 + 页面 `id`（根级为 `/<id>`）。 */
  path?: string
  /** 同一父级下的排序，缺省 0。 */
  order?: number
  /** true = 不进侧栏（详情页仍可直达）；缺省 false。 */
  hidden?: boolean
  /** 页面权限码；缺省空串 = 登录即可见。 */
  permission?: string
}

/**
 * 页面里的受控按钮 / 操作项，对应 Studio `v-meta` 采集出的 `type: 3` 菜单行。
 *
 * `id` 是页内稳定标识（改按钮文案不能让角色授权漂移），`name` 给管理端展示，
 * `permission` 是权限码（多个用换行分隔，与 v-meta 一致，管理员按这个码给角色授权）。
 */
export interface PageAction {
  id: string
  name: string
  permission?: string
  icon?: string
  order?: number
  hidden?: boolean
}

export interface Contribution {
  id: string
  title: string
  icon?: string
  /** 页面使用的宿主壳；缺省为后台壳。 */
  layout?: 'admin' | 'mobile' | 'fullscreen'
  /** 菜单层级、路径、显隐与权限码；省略 = 根级、无权限码。 */
  menu?: PageMenu
  /** 页面自己用 vue-router 管理子路径时，宿主把 `<路径>/*` 都交给同一页面实例。 */
  subpaths?: boolean
  /** 页面按钮与权限声明；管理端据此给角色分配按钮权限。 */
  actions?: readonly PageAction[]
  mount(target: HTMLElement): void | (() => void)
}

export interface SlotContribution {
  id: string
  title: string
  icon?: string
  slot: string
  mount(target: HTMLElement): void | (() => void)
}

/** 宿主提供的 `std:layout` 服务；`registerPage` / `registerSlot` 通过 `ctx.effect()` 托管贡献项生命周期。 */
export interface LayoutService {
  register(kind: 'page', item: Contribution): () => void
  register(kind: 'slot', item: SlotContribution): () => void
}

/** 页面助手工具：形状与 `@zjarlin/ui-ports/shared/page-agent.ts` 的 `PageAgentTool` 一致。 */
export interface PageAgentTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute: (args: unknown, signal: AbortSignal) => unknown | Promise<unknown>
}

/** 页面级页面助手声明：与 `@zjarlin/ui-ports/shared/page-agent.ts` 的 `PageAgentOptions` 一致。 */
export interface PageAgentOptions {
  id: () => string
  /** 页面级提示词；按当前页面动态返回。 */
  prompt: () => string
  getContext: () => unknown
  /** 当前资源的独立会话键；变化时取消在途请求并切换对话历史。 */
  sessionKey?: () => string
  /** 可按当前模式在提交时裁剪工具。 */
  tools: PageAgentTool[] | (() => PageAgentTool[])
  /** 页面专属示例提示词；页面助手 ✦ 按钮据此列出样例并回填输入框。 */
  suggestions?: string[] | (() => string[])
  enabled?: () => boolean
  panelTarget?: () => HTMLElement | null
  /** 页面需要宿主内置的高斯溅射查看/生成工具；未声明的页面不暴露这两个工具。 */
  splat?: boolean
}

/** 宿主提供的 `std:page-agent` 服务；`registerPageAgent` 用 `ctx.effect()` 托管页面级工具与提示词。 */
export interface PageAgentService {
  register(options: PageAgentOptions): () => void
  /** 打开宿主已挂载的页面助手面板；旧宿主可能没有该方法。 */
  open?(): void
}

/** 宿主提供的 `std:devtools` 服务（只有 DevTools 实际安装后才存在）。 */
export interface DevToolsService {
  open(): void
  close(): void
  installed(): boolean
  visible(): boolean
}

/** 登录主体：与宿主 `std:auth` 的 `principal.value` 同形。 */
export interface Principal {
  user: string
  tenant: string
  role?: 'admin' | 'operator' | 'viewer'
  homeTenant?: string
  anonymous?: boolean
  actions?: readonly string[]
}

/** 宿主 `std:auth` 会话服务；插件可选依赖它读取当前登录态，不直接依赖身份实现包。 */
export interface AuthService {
  readonly principal: { readonly value?: Principal }
  readonly isAdmin?: { readonly value?: boolean }
  readonly ready?: { readonly value?: boolean }
  readonly tabsKey?: { readonly value?: string }
  login?(user: string, tenant: string, password: string): Promise<Principal>
  logout?(): Promise<void>
  switchTenant?(tenant: string): Promise<Principal>
  request?(path: string, body?: BodyInit, method?: 'POST' | 'PATCH' | 'PUT'): Promise<unknown>
}

/** 宿主中性的权限快照：只读当前授予值，不暴露身份实现。 */
export interface PermissionSnapshot {
  permissions: readonly string[]
  roles: readonly string[]
}

/** 宿主中性的权限能力；插件不得从 std:auth.principal 推断权限码。 */
export interface PermissionService {
  can(code: string): boolean
  snapshot(): PermissionSnapshot
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'std:layout': LayoutService
    'std:router': Router
    'std:page-agent': PageAgentService
    'std:devtools': DevToolsService
    'std:auth': AuthService
    'std:permission': PermissionService
  }
}

export declare function registerPage(ctx: Context, page: Contribution): void
export declare function registerSlot(ctx: Context, slot: SlotContribution): void
export declare function registerPageAgent(ctx: Context, options: PageAgentOptions): void

/** 读取宿主 `std:auth` 服务；未安装身份插件时给出明确错误。 */
export declare function auth(ctx: Context): AuthService
/** 读取宿主 `std:permission` 中性权限能力；未安装权限能力时给出明确错误。 */
export declare function permissionService(ctx: Context): PermissionService
