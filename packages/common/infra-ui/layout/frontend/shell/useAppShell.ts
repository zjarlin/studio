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
 * 0. `mode=run`（运行态呈现）—— 见下；
 * 1. `route.meta.layout` —— 页面自己的 `defineOptions({ layout })`（正式写法），
 *    或 `v-meta={ layout }`（兼容写法）；两者都由构建期采集器归一到同一个值，
 *    再经 `planMenuRoutes()` 写进路由 `meta`；
 * 2. `route.meta.mobileScreen` —— `layout: 'mobile'` 的旧写法，等价；
 * 3. 页面组件的 `layout` 选项 —— **手写路由**（不进菜单的独立页面与测试）没有构建期声明，
 *    只能直接读组件。
 *
 * 菜单页的第 3 条永远读不到：`ComponentPage` 把组件包进了 `defineAsyncComponent`，
 * 包装器上没有 `layout`。所以菜单页的权威只有第 1 条 —— 它来自 `defineOptions`。
 *
 * 已确认的路由记录含解析后的页面组件，不为读取布局选项二次调用懒加载器。
 */
/**
 * 运行态呈现的判据：`?mode=run`。
 *
 * 契约本体在 `scada-ui` 的 `runtime-presentation.mjs`（那里还有 `standalone=1` 的补齐规则），
 * 但壳在布局包，不能反过来 import 业务包 —— 布局只认这一个参数名。
 * 重复一个字符串常量比造一条 `layout ← 业务包` 的上行边便宜得多。
 */
const runtimePresentation = (query: Record<string, unknown> | undefined): boolean =>
    query?.mode === 'run'

/** 三选一的壳名判定；`route.meta` 是 `unknown` 索引，组件选项也可能是任意值。 */
const isShell = (value: unknown): value is AppShell =>
    value === 'admin' || value === 'mobile' || value === 'fullscreen'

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
        // 运行态呈现（`mode=run`，组态画面 / 大屏投屏）：不挂壳，整页独占视口。
        //
        // 它表达的是「这一份画面正在被播放」，不是「你在什么设备上」—— 同一条链接在
        // 手机上和大屏上打开都是无壳。没有这一条时，大屏只能在工作台里跑，
        // 侧栏、顶栏、页签会一直占着画面四周（`useProjectWorkspace` 的 README 早就写着
        // 「进入后隐藏应用外壳」，但外壳的选择只在本函数里，它改不到）。
        if (runtimePresentation(route.query)) return 'fullscreen'
        // 装配占位页（`/`）与兜底页不挂后台：骨架屏带着侧栏闪一下、404 套着侧栏，
        // 都会让人以为「页面出来了」。
        if (!route.matched.length || route.name === 'not-found' || route.name === 'app-entry') {
            return 'fullscreen'
        }
        const declared = route.meta.layout
        if (isShell(declared)) return declared
        if (route.meta.mobileScreen === true) return 'mobile'
        // 最后一条只服务手写路由：菜单页的组件是 `defineAsyncComponent` 包装器，
        // 页面自己的 `layout` 在被包起来的那一层，这里读不到（会恒为 undefined）。
        const page = route.matched.at(-1)?.components?.default as
            | { layout?: unknown; type?: { layout?: unknown } }
            | undefined
        const option = page?.layout ?? page?.type?.layout
        return isShell(option) ? option : 'admin'
    })

    return { route, session, shellOf }
}
