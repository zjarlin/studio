import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { bindScopedService } from '@zjarlin/cordis-ext/frontend/vue'
import { hasSession, sessionRevision } from '@zjarlin/system-auth/session'
import { MENU_ITEMS } from './extensions.ts'
import { toMenuItems } from './menuItems.ts'
import { useLayoutSession } from './useShellLayout.ts'

/**
 * 页面壳：这一页外面套什么。
 *
 * - `admin`：后台外框（侧栏 + 顶栏 + 页签）；
 * - `mobile`：移动业务壳（现场页）；
 * - `fullscreen`：什么都不套，整页自己占满视口。
 */
export type AppShell = 'admin' | 'mobile' | 'fullscreen'

/**
 * 宿主根组件需要的那一份状态：已登录会话 + 这一页用哪个壳。
 *
 * ## 为什么选壳在这里，而不在某个 `<XxxLayout>` 组件里
 *
 * 选壳是**应用级**判断：它要同时看路由（`meta`）与会话（没登录就没有壳），
 * 而「壳的三种形态」彼此平级、互不嵌套。以前它住在 `SessionLayout.vue` 里 ——
 * 那个组件既是「会话装配」又是「壳的分派器」，名字和职责都不准确，还让
 * 「装配占位页不挂后台」这条规则藏在一个布局组件内部。
 *
 * 现在宿主 `ui/src/App.vue` 直接写三个分支；本函数只负责算 `shellOf`
 * 和**两个壳都要读的**那棵树。
 *
 * ## 选壳的优先级
 *
 * 1. `route.meta.layout` —— 构建期从 `v-meta="{ layout: '…' }"` 采集（见 `ui/src/router.ts`）。
 *    菜单页面的路由记录是运行期按数据库行动态挂载的，组件本身**没有**静态的 `layout` 选项，
 *    所以源码里声明才是权威；
 * 2. `route.meta.mobileScreen` —— `layout: 'mobile'` 的旧写法，等价；
 * 3. 组件的 `defineOptions({ layout: 'mobile' })` —— 给不进菜单的独立页面与测试用，
 *    这些页面的路由是手写的，没有构建期声明。
 *
 * 已确认的路由记录含解析后的页面组件，不为读取布局选项二次调用懒加载器。
 */
export function useAppShell() {
    const route = useRoute()
    const session = useLayoutSession()

    // 菜单项只算一次，两个壳都读这一份：后台侧栏把它交给 ShellSidebar，
    // 移动壳的导航条（若注册）读的也是它。移动端因此没有「自己的遍历」，
    // 也就不可能出现「PC 显示了、手机上却不显示」的第二套显隐规则。
    bindScopedService(MENU_ITEMS, computed(() => toMenuItems(session.navigation?.value ?? [])))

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
        // 公开页（登录）与「还没有会话」的瞬间不挂壳：没有侧栏，也不会触发装配。
        if (route.meta.public === true || !hasSession()) return 'fullscreen'
        // 装配占位页（`/`）与兜底页不挂后台：骨架屏带着侧栏闪一下、404 套着侧栏，
        // 都会让人以为「页面出来了」。
        if (!route.matched.length || route.name === 'not-found' || route.name === 'app-entry') {
            return 'fullscreen'
        }
        const declared = route.meta.layout
        if (declared === 'admin' || declared === 'mobile' || declared === 'fullscreen') return declared
        if (route.meta.mobileScreen === true) return 'mobile'
        const page = route.matched.at(-1)?.components?.default
        return page && 'layout' in page && page.layout === 'mobile' ? 'mobile' : 'admin'
    })

    return { route, session, shellOf }
}
