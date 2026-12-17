import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { bindScopedService, useService } from '@zjarlin/cordis-ext/frontend/vue'
import { hasSession, isHostAuthConfigured, sessionRevision } from '@zjarlin/ui-ports/host/auth'
import { MENU_ITEMS } from './extensions.ts'
import { toMenuItems } from './menuItems.ts'
import {
    selectMenuItems,
    selectShell,
    type ResolvedShell,
    type ShellComponentOption
} from './shellSelection.ts'
import { useLayoutSession } from './useShellLayout.ts'

/**
 * 页面壳：这一页外面套什么。
 *
 * - `admin`：后台外框（侧栏 + 顶栏 + 页签）；
 * - `mobile`：移动业务壳（现场页）；
 * - `fullscreen`：什么都不套，整页自己占满视口。
 *
 * ## 「移动还是桌面」由谁决定
 *
 * **不由路由地址决定**。三件事分工，别混着理解：
 *
 * | 问题 | 判据 | 例子 |
 * | --- | --- | --- |
 * | 这一页的**形状**是单列还是后台 | 页面自己的 `defineOptions({ layout })`（`admin` / `mobile` / `fullscreen`） | 现场作业页写 `layout: 'mobile'` |
 * | 后台壳在窄屏长什么样 | 视口断点（`viewport.ts` 的 `MOBILE_QUERY`） | `AdminLayout` 在 `< md`（`<= 767.9px`）把侧栏变成抽屉 |
 * | 登录页用哪套排版 | 同一个视口断点 | `/login` 一条地址，两套排版 |
 *
 * 以前登录页把设备写进地址（`/m/login`），于是同一台手机打开桌面链接就落错一屏；
 * 现在地址只表达「这一页是谁」，不表达「你在什么设备上」。
 */
export type AppShell = ResolvedShell

/**
 * 宿主根组件需要的那一份状态：导航、设置入口与这一页用哪个壳。
 *
 * 选壳是应用级判断，但**不等于登录判断**：没有认证端口的底座默认可以带后台壳，
 * 有认证的宿主才把公开页 / 未登录瞬间解释成不挂壳。具体规则只有一份，住在
 * `shellSelection.ts`，这里只负责把路由与会话端口接进去。
 *
 * 页面形状仍由 `defineOptions({ layout })` 或 `route.meta.layout` 决定；视口只决定
 * 后台壳在窄屏上如何折叠，不改变页面形状。
 */
/**
 * 运行态呈现的判据：`?mode=run`。
 *
 * 契约本体在 `scada-ui` 的 `runtime-presentation.mjs`（那里还有 `standalone=1` 的补齐规则），
 * 但壳在布局包，不能反过来 import 业务包 —— 布局只认这一个参数名。
 * 重复一个字符串常量比造一条 `layout ← 业务包` 的上行边便宜得多。
 */
export function useAppShell() {
    const route = useRoute()
    const session = useLayoutSession()

    // 无认证底座可以由宿主直接绑定一份静态 MENU_ITEMS。先夹住祖先容器里的值，再把
    // 会话菜单叠上去：有认证且已登录时以会话菜单为准，没有认证时保留宿主那份静态树。
    // 这既让最小底座不登录也能显示顶栏、侧栏与菜单，又不会让已登录应用读到两套数据。
    const hostMenuItems = useService(MENU_ITEMS, { optional: true })
    const authConfigured = isHostAuthConfigured()
    const sessionMenuItems = computed(() => toMenuItems(session.navigation?.value ?? []))
    bindScopedService(
        MENU_ITEMS,
        computed(() => {
            // hasSession 是函数端口，sessionRevision 才是 Vue 可订阅的会话变化信号。
            void sessionRevision.value
            return selectMenuItems({
                hostItems: hostMenuItems?.value,
                sessionItems: sessionMenuItems.value,
                authConfigured,
                sessionActive: hasSession()
            })
        })
    )

    // 会话变了就重新装配一次。
    //
    // 以前这一步是「`SessionLayout` 带 `:key="sessionRevision"`」顺带做出来的：revision 一变，
    // 组件重建，`onMounted` 里那次 `refreshNavigation()` 自然重跑。现在装配提到了根组件上，
    // 根组件**不重建**（它要跨登录/登出活着），所以显式在这里接住：
    // - 登录成功：挂载那一刻还没有会话，装配被闸门跳过，这里补上；
    // - 切租户：权限与菜单都随租户变，必须重取；
    // - 退出：清空，避免同一标签页换个人登录后先看到上一个人的菜单。
    watch(sessionRevision, () => {
        if (hasSession()) {
            void session.refreshNavigation()
            return
        }
        if (session.navigation) session.navigation.value = []
        if (session.navigationError) session.navigationError.value = ''
    })

    const shellOf = computed<AppShell>(() => {
        // 会话不是「壳有没有」的唯一法官：没有认证端口默认带壳；有认证时，受保护页未登录
        // 先保持全屏，公开页可用显式 layout 选择带壳，其余仍按默认后台处理。sessionRevision
        // 让登录/退出立即重算；组件选项只服务手写路由，菜单页的形状在 route.meta.layout。
        void sessionRevision.value
        void route.fullPath
        const page = route.matched.at(-1)?.components?.default as ShellComponentOption | undefined
        return selectShell({
            route,
            component: page,
            authConfigured,
            sessionActive: hasSession()
        })
    })

    return { route, session, shellOf }
}
