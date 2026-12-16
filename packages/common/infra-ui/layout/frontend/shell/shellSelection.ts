import type { NavigationItem } from '@zjarlin/navigation/menu'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

/**
 * 页面壳的三种形态。与 `useAppShell` 的返回值保持同一份字面量集合。
 */
export type ResolvedShell = 'admin' | 'mobile' | 'fullscreen'

/** 与 `useAppShell` 约定的三种布局声明保持一致。 */
export type DeclaredShell = ResolvedShell

const isShell = (value: unknown): value is DeclaredShell =>
    value === 'admin' || value === 'mobile' || value === 'fullscreen'

/** 手写路由的组件选项；菜单页会被异步包装，因此只有独立页面通常能读到它。 */
export interface ShellComponentOption {
    layout?: unknown
    type?: { layout?: unknown }
}

export interface ShellSelectionInput {
    route: Pick<RouteLocationNormalizedLoaded, 'matched' | 'meta' | 'name' | 'query'>
    component?: ShellComponentOption
    /** 宿主是否装配了认证端口。没有认证的底座不应被当成「未登录」。 */
    authConfigured: boolean
    sessionActive: boolean
}

/**
 * 计算当前路由该挂哪一种壳。
 *
 * 顺序是规格的一部分：
 * 1. 运行态画面永远整页播放；
 * 2. 未匹配页与 404 不挂壳；认证宿主的入口门也先不挂壳，避免跳首页前闪一下侧栏。
 *    无认证底座的入口门就是普通可停留页，会继续走后面的默认后台壳；
 * 3. 有认证端口但还没有会话时，受保护页先不挂壳，等宿主守卫跳登录；公开页可以继续走
 *    下面的显式形状，所以「公开但不是登录页」仍能主动选择带壳；
 * 4. 页面显式声明的形状（`admin` / `mobile` / `fullscreen`）优先于公开页的默认值；
 *    没有显式形状的公开页（典型是登录页）仍默认不挂壳；
 * 5. **没有认证端口的底座**默认挂后台壳。`ui-ports` 的缺席认证兜底只会恒报
 *    `hasSession() === false`，不能把它解释成「这里必须跳登录」。
 */
export function selectShell({
    route,
    component,
    authConfigured,
    sessionActive
}: ShellSelectionInput): ResolvedShell {
    if (route.query?.mode === 'run') return 'fullscreen'
    if (!route.matched.length || route.name === 'not-found') return 'fullscreen'
    // 认证宿主里的入口门只是去首页前的过渡页；无认证底座没有「跳去登录/首页」这件事，
    // 它要在自己的顶栏、侧栏和设置中心里展示宿主就绪页及静态菜单。
    if (route.name === 'app-entry' && authConfigured) return 'fullscreen'
    // 受保护页在未登录瞬间不先长出一副可操作的壳；宿主守卫随后会把它送去登录。
    if (authConfigured && !sessionActive && route.meta.public !== true) return 'fullscreen'

    const declared = route.meta.layout
    if (isShell(declared)) return declared
    if (route.meta.mobileScreen === true) return 'mobile'
    const componentLayout = component?.layout ?? component?.type?.layout
    if (isShell(componentLayout)) return componentLayout

    if (authConfigured && route.meta.public === true) return 'fullscreen'
    return 'admin'
}

/**
 * 决定本轮导航树来源。
 *
 * 装了认证且已经登录时，权限接口返回的会话菜单是唯一真相；没有认证时保留宿主预绑的
 * 静态菜单，最小底座才能真正不登录运行。有认证但暂时没登录时也允许静态菜单，服务的是
 * 显式 `layout: 'admin'` 的公开页，而不是把某位用户的旧菜单留下来（会话菜单此时为空）。
 */
export function selectMenuItems({
    hostItems,
    sessionItems,
    authConfigured,
    sessionActive
}: {
    hostItems?: readonly NavigationItem[]
    sessionItems: readonly NavigationItem[]
    authConfigured: boolean
    sessionActive: boolean
}): NavigationItem[] {
    if (authConfigured) return [...(sessionActive ? sessionItems : hostItems ?? [])]
    return [...(hostItems ?? sessionItems)]
}
