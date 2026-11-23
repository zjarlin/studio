<script setup lang="ts">
import { computed, inject, provide, ref, watch, type ComputedRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { appConfig, settings } from '@ui-kit/host/config'
import { getVisitTenantId, getSessionState } from '@zjarlin/system-auth/session'
import { t } from '@ui-kit/locales/index.ts'
import { homePage } from '@ui-kit/host/router'
import { getNoCachePaths, menuAccessPending, menuAssemblyError } from '@ui-kit/features/navigation/access'
import type { NavigationItem as MenuItem } from '@ui-kit/components/NavigationMenu'
import TagsView from './TagsView.vue'
import { cacheKeyOf, cacheQueryKeysOf, tabKeyOf } from './pageTabs.mjs'
import { usePageTabs } from './usePageTabs.ts'
import SettingsDrawer from './SettingsDrawer.vue'
import { providePageAgent } from '@zjarlin/page-agent'
// 壳的四块结构各自一个文件：侧栏（ShellSidebar）/ 顶栏（ShellHeader）/
// 页脚（ShellFooter）只负责渲染，状态收在本文件与 useShellLayout。
import ShellSidebar from './ShellSidebar.vue'
import ShellHeader from './ShellHeader.vue'
import ShellFooter from './ShellFooter.vue'
import { LAYOUT_SESSION, useLayoutSession, useShellLayout } from './useShellLayout.ts'
import { toMenuItems } from './menuItems.ts'
import {
    LAYOUT_HEADER_SLOT,
    LAYOUT_REGISTRY_KEY,
    MENU_ITEMS,
    OPEN_SETTINGS,
    LAYOUT_SIDEBAR_MENU_ADMIN_SLOT,
    LAYOUT_SIDEBAR_MENU_SORT_SLOT,
    useLayoutSlot,
    type SidebarMenuAdminHandle,
    type SidebarMenuSort,
} from './extensions.ts'

const layoutRegistry = inject(LAYOUT_REGISTRY_KEY)
if (!layoutRegistry) {
    throw new Error('布局注册表未安装：需先装载 layout/runtime 与 layout/vue-host 插件')
}

const { navigation, navigationError, refreshNavigation, title, pageTitle } = inject(LAYOUT_SESSION, useLayoutSession, true)
// 侧栏菜单的唯一实现在 @ui-kit/components/NavigationMenu；导航树到菜单项的映射见 ./menuItems，
// 且由 SessionLayout 算好后经 MENU_ITEMS 注入 —— 移动壳读的是同一个计算值。
const injectedMenuItems = inject<ComputedRef<MenuItem[]> | null>(MENU_ITEMS, null)
const menuItems = injectedMenuItems ?? computed<MenuItem[]>(() => toMenuItems(navigation.value))
// 菜单被编辑、用户点重试：必须重取身份/权限，不能复用内存里那份。
const reloadNavigation = () => refreshNavigation({ reload: true })
// 没有注入菜单排序能力时保持只读导航，渲染层仍可复用。
const readOnlyMenuSort: SidebarMenuSort = {
    canDrag: () => false,
    canDrop: () => false,
    move: () => undefined
}
const menuSort = ref<SidebarMenuSort>(readOnlyMenuSort)
const sortExtensions = useLayoutSlot(layoutRegistry, LAYOUT_SIDEBAR_MENU_SORT_SLOT)
watch(
    () => sortExtensions.value[0],
    (contribution) => {
        menuSort.value = contribution?.create(reloadNavigation) ?? readOnlyMenuSort
    },
    { immediate: true },
)
const sidebarMenuAdminRef = ref<SidebarMenuAdminHandle>()
const openContextMenu = (item: MenuItem, event: MouseEvent) =>
  sidebarMenuAdminRef.value?.open(item, event)

providePageAgent()
const agentIdentity = computed(() => {
    const session = getSessionState()
    return [appConfig.appId, session.userId, session.tenantId, session.visitTenantId].join(':')
})
const route = useRoute()
const router = useRouter()
// 装配失败时兜底页自己会渲染整块错误态（带重试），这里不再重复挂一条告警。
// 自动重试窗口内也不挂：那段时间 `menuAccessPending` 仍是加载态，此时弹出错误条
// 会让用户先看到一次「菜单加载失败」再被纠正（实测闪 0.18s）。
const showNavigationAlert = computed(
    () =>
        Boolean(navigationError.value) &&
        !menuAccessPending.value &&
        !((route.name === 'not-found' || route.name === 'app-entry') && menuAssemblyError.value)
)
// 顶栏业务组件由功能包注册；组件自身负责权限与数据可见性。
const headerExtensions = useLayoutSlot(layoutRegistry, LAYOUT_HEADER_SLOT)
const headerContributions = computed(() =>
    [...headerExtensions.value].sort(
        (left, right) => (left.order ?? 0) - (right.order ?? 0),
    ),
)
const adminExtensions = useLayoutSlot(layoutRegistry, LAYOUT_SIDEBAR_MENU_ADMIN_SLOT)
const sidebarMenuAdmin = computed(() => adminExtensions.value[0]?.component)
const { collapsed, isMobile, mobileMenuOpen, fullscreen, toggleMenu, toggleFullscreen, closeMobileMenu } =
    useShellLayout()
const settingsVisible = ref(false)
// 页签状态（身份、固定首页、批量关闭、刷新计数）收在 usePageTabs，布局只渲染。
const homeTab = computed(() =>
    homePage.value ? { ...homePage.value, title: t(homePage.value.title) } : null
)
const { tabs, refreshVersion, closeTab, handleTabAction } = usePageTabs({
    route,
    router,
    home: homeTab,
    pageTitle: () => pageTitle.value,
    onRouteChange: () => {
        closeMobileMenu()
    }
})
// 缓存身份 = 页面身份，不是 fullPath。
// 用 fullPath 时组态工作台每切一次工具就换一个 key，KeepAlive 里堆出多个同名实例，
// 每个实例各持一份 tool/selectedView，路由一变全体 onActivated 互相把 URL 改回去
// （点一下「大屏」会连着走 drawing → dashboards → workshop）。
// 页面若以 query 区分「另一条记录」（如 ?id= 详情），在组件里
// defineOptions({ cacheQueryKeys: ['id'] }) 声明即可。
// 路由名也要参与：菜单路由是异步装配的，首帧可能先命中 /:pathMatch(.*)* 兜底路由，
// 它和真实页面同 path —— 只按 path 做 key 会让两个不同类型的组件抢同一个缓存位。
const pageCacheKey = (component: unknown) => {
    const keys = cacheQueryKeysOf(route.meta, component)
    // 被访问租户进入缓存身份：切租户后旧实例必须退场，页面才会按新租户重新取数。
    // 不能只靠 watch —— 页面里各处的列表/选中项/草稿都是实例级状态，复用实例一定会串。
    const tenant = getVisitTenantId()
    // refreshVersion 是 ref：不取 .value 会拼成 '[object Object]'，刷新按钮永远换不到新 key。
    return `${String(route.name)}:${cacheKeyOf(route.path, route.query, keys)}:${tenant}:${refreshVersion.value}`
}
// 菜单缓存遵循界面配置，个人中心作为壳入口保留缓存。
const cacheablePage = computed(() => {
    // 兜底 404 不缓存：它的 path 与被兜住的真实地址相同，缓存下来会顶掉真实页面。
    if (route.name === 'not-found' || route.name === 'login') {
        return false
    }
    if (route.path === '/user/profile') {
        return true
    }
    return !getNoCachePaths().has(route.matched.at(-1)?.path ?? route.path)
})

const settingsTab = ref('appearance')
function openSettings(tab = 'appearance') {
    settingsTab.value = tab
    settingsVisible.value = true
}
provide(OPEN_SETTINGS, openSettings)
provide('openSettings', openSettings)

</script>

<template>
    <div class="admin-layout" :class="{ 'is-collapsed': collapsed, 'menu-open': mobileMenuOpen }">
        <a class="skip-link" href="#main-content">{{ t('app.skipContent') }}</a>
        <button v-if="isMobile && mobileMenuOpen" class="menu-backdrop" :aria-label="t('app.closeMenu')"
            @click="closeMobileMenu" />
        <ShellSidebar :items="menuItems" :active-path="route.path" :collapsed="collapsed"
            :inert="isMobile && !mobileMenuOpen" :can-drag="menuSort.canDrag" :can-drop="menuSort.canDrop"
            @select="(id: string) => router.push(id)" @move="menuSort.move" @contextmenu="openContextMenu" />

        <div class="app-main">
            <ShellHeader :header-contributions="headerContributions" :collapsed="collapsed" :is-mobile="isMobile" :fullscreen="fullscreen"
                :show-breadcrumb="settings.showBreadcrumb"
                :route-path="route.path" :route-full-path="route.fullPath" :page-title="pageTitle"
                :agent-identity="agentIdentity" @toggle-menu="toggleMenu" @toggle-fullscreen="toggleFullscreen"
                @open-settings="openSettings()" />

            <TagsView v-if="settings.showTagsView" :tabs="tabs" :pinned-key="tabKeyOf(homePage?.path)"
                :show-icons="settings.showTagsIcon" :active-key="tabKeyOf(route.path)" @close="closeTab"
                @action="handleTabAction" />

            <main id="main-content" class="app-content" tabindex="-1">
                <ElAlert v-if="showNavigationAlert" :title="navigationError" type="error" :closable="false">
                    <ElButton text @click="reloadNavigation">{{ t('app.retryNavigation') }}</ElButton>
                </ElAlert>
                <RouterView v-slot="{ Component }">
                    <KeepAlive :max="12">
                        <component :is="Component" v-if="cacheablePage" :key="pageCacheKey(Component)" />
                    </KeepAlive>
                    <component :is="Component" v-if="!cacheablePage" :key="pageCacheKey(Component)" />
                </RouterView>
            </main>
            <ShellFooter v-if="settings.showFooter" :footer="settings.footer" :title="title" />
        </div>
        <SettingsDrawer v-model="settingsVisible" :initial-section="settingsTab" />
        <component :is="sidebarMenuAdmin" v-if="sidebarMenuAdmin" ref="sidebarMenuAdminRef"
            :on-saved="reloadNavigation" />
    </div>
</template>
