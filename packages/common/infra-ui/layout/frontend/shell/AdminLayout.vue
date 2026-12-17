<script setup lang="ts">
import type { NavigationItem } from '@zjarlin/navigation/menu'
import {
  getNoCachePaths,
  menuAccessPending,
  menuAssemblyError
} from '@zjarlin/navigation/access'
import { appConfig, settings } from '@zjarlin/config-center/host'
import { homePage } from '@zjarlin/navigation/router'
import { bindScopedService, useAll, useService } from '@zjarlin/cordis-ext/frontend/vue'
import { t } from '@zjarlin/i18n/messages'
import { getSessionState, getVisitTenantId } from '@zjarlin/ui-ports/host/auth'
import { HeaderContribution } from '@zjarlin/ui-ports/host'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Logo from './Logo.vue'
import TagsView from './TagsView.vue'
// 壳的四块结构各自一个文件：侧栏（ShellSidebar / ShellColumnsSidebar）/ 顶栏（ShellHeader）/
// 页脚（ShellFooter）只负责渲染，状态收在本文件与 useShellLayout。
import ShellColumnsSidebar from './ShellColumnsSidebar.vue'
import ShellFooter from './ShellFooter.vue'
import ShellHeader from './ShellHeader.vue'
import ShellSidebar from './ShellSidebar.vue'
import { delegateContextMenu } from './contextMenu.ts'
import { iconFor } from './menuIcons.ts'
import { menuModeForViewport } from './menuMode.ts'
import {
  LayoutOverlayContribution,
  MENU_ITEMS,
  OPEN_SETTINGS,
  SidebarMenuAdminContribution,
  SidebarMenuSortContribution,
  type SidebarMenuAdminHandle,
  type SidebarMenuSort
} from './extensions.ts'
import { toMenuItems } from './menuItems.ts'
import { cacheKeyOf, cacheQueryKeysOf, isCacheablePage, tabKeyOf } from './pageTabs.mjs'
import { usePageTabs } from './usePageTabs.ts'
import { useLayoutSession, useShellLayout } from './useShellLayout.ts'

const props = defineProps<{ session?: ReturnType<typeof useLayoutSession> }>()

const { navigation, navigationError, refreshNavigation, title, pageTitle } =
  props.session ?? useLayoutSession()
// 侧栏菜单的唯一实现在 @zjarlin/navigation/menu；导航树到菜单项的映射见 ./menuItems，
// 且由 `useAppShell`（宿主 `App.vue`）算好后经 MENU_ITEMS 注入 —— 移动壳读的是同一个计算值。
const injectedMenuItems = useService(MENU_ITEMS, { optional: true })
const menuItems = injectedMenuItems ?? computed<NavigationItem[]>(() => toMenuItems(navigation.value))
// 菜单被编辑、用户点重试：必须重取身份/权限，不能复用内存里那份。
const reloadNavigation = () => refreshNavigation({ reload: true })
// 没有注入菜单排序能力时保持只读导航，渲染层仍可复用。
const readOnlyMenuSort: SidebarMenuSort = {
  canDrag: () => false,
  canDrop: () => false,
  move: () => undefined
}
const menuSort = ref<SidebarMenuSort>(readOnlyMenuSort)
// `useAll` 已按 `order` 升序；排序扩展只有第一个生效，其余的是被遮蔽的实现。
const sortExtensions = useAll(SidebarMenuSortContribution)
watch(
  () => sortExtensions.value[0],
  (contribution) => {
    menuSort.value = contribution?.create(reloadNavigation) ?? readOnlyMenuSort
  },
  { immediate: true }
)
const sidebarMenuAdminRef = ref<SidebarMenuAdminHandle>()
const openContextMenu = (item: NavigationItem, event: MouseEvent) => {
  // 公共菜单不再无条件阻止默认行为；只有管理扩展确实弹出了菜单才接管右键。
  delegateContextMenu(event, () => sidebarMenuAdminRef.value?.open(item, event))
}

// 页面助手的注册表由 `system-agent` 的布局插件装进容器（`./layout-plugin`），
// 壳不 import 它：这里只把「谁来占顶栏助手槽」交给容器里的贡献点。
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
// 顶栏业务组件由功能包通过中性端口 `HeaderContribution` 贡献；组件自身负责权限与数据可见性。
// 顺序已由 `useAll` 按 `order` 排好，壳不再自己排一次。
const headerContributions = useAll<HeaderContribution>(HeaderContribution)
// 覆盖层由业务包贡献；组件自身可能不渲染任何 DOM，但必须有挂载点才能建立 WS 订阅。
const overlayContributions = useAll<LayoutOverlayContribution>(LayoutOverlayContribution)
const adminExtensions = useAll(SidebarMenuAdminContribution)
const sidebarMenuAdmin = computed(() => adminExtensions.value[0]?.component)
const {
  collapsed,
  isMobile,
  mobileMenuOpen,
  fullscreen,
  toggleMenu,
  toggleFullscreen,
  closeMobileMenu
} = useShellLayout()
// 桌面菜单形态由偏好决定；移动端固定单列抽屉（`menuModeForViewport`）—— 抽屉里放不下双栏，
// 顶栏也排不开一排一级菜单。这是「这个壳长什么样」，不是第二套菜单显隐。
const menuMode = computed(() => menuModeForViewport(settings.menuMode, isMobile.value))
const settingsVisible = ref(false)
const settingsOpened = ref(false)
const SettingsDrawer = defineAsyncComponent(() => import('./SettingsDrawer.vue'))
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
  // 判据在 `isCacheablePage()` 里（可单测）：菜单装配算出的脏路径集合 + 组件自己的
  // `defineOptions({ keepAlive: false })`，两条各自服务菜单页与独立页面。
  return isCacheablePage(
    route.matched.at(-1)?.path ?? route.path,
    route.matched.at(-1)?.components?.default,
    getNoCachePaths()
  )
})

const tagsLabels = computed(() => ({
  navigation: t('app.tabs'),
  scrollLeft: t('tabs.scrollLeft'),
  scrollRight: t('tabs.scrollRight'),
  refresh: t('tabs.refresh'),
  actions: t('tabs.actions'),
  closeTab: t('app.closeTab'),
  commands: {
    refresh: t('tabs.refresh'),
    closeCurrent: t('tabs.closeCurrent'),
    closeOther: t('tabs.closeOther'),
    closeLeft: t('tabs.closeLeft'),
    closeRight: t('tabs.closeRight'),
    closeAll: t('tabs.closeAll')
  }
}))

const settingsTab = ref('appearance')
function openSettings(tab = 'appearance') {
  settingsTab.value = tab
  settingsOpened.value = true
  settingsVisible.value = true
}
bindScopedService(OPEN_SETTINGS, openSettings)
</script>

<template>
  <div
    class="admin-layout"
    :class="{
      'is-collapsed': collapsed && menuMode !== 'top',
      'menu-open': mobileMenuOpen,
      'menu-top': menuMode === 'top',
      'menu-columns': menuMode === 'columns'
    }"
  >
    <a class="skip-link" href="#main-content">{{ t('app.skipContent') }}</a>
    <button
      v-if="isMobile && mobileMenuOpen"
      class="menu-backdrop"
      :aria-label="t('app.closeMenu')"
      @click="closeMobileMenu"
    />
    <ShellColumnsSidebar
      v-if="menuMode === 'columns'"
      :items="menuItems"
      :active-path="route.path"
      :collapsed="collapsed"
      :inert="isMobile && !mobileMenuOpen"
      :show-logo="settings.showLogo"
      :unique-opened="settings.uniqueOpened"
      :navigation-label="t('app.navigation')"
      :menu-roots-label="t('app.menuRoots')"
      :icon-for="iconFor"
      :can-drag="menuSort.canDrag"
      :can-drop="menuSort.canDrop"
      @select="(id: string) => router.push(id)"
      @move="menuSort.move"
      @contextmenu="openContextMenu"
      @expand="settings.collapsed = false"
    >
      <template #brand="{ collapsed: brandCollapsed }">
        <Logo :collapsed="brandCollapsed" />
      </template>
    </ShellColumnsSidebar>
    <ShellSidebar
      v-else-if="menuMode === 'side'"
      :items="menuItems"
      :active-path="route.path"
      :collapsed="collapsed"
      :inert="isMobile && !mobileMenuOpen"
      :show-logo="settings.showLogo"
      :unique-opened="settings.uniqueOpened"
      :navigation-label="t('app.navigation')"
      :icon-for="iconFor"
      :can-drag="menuSort.canDrag"
      :can-drop="menuSort.canDrop"
      @select="(id: string) => router.push(id)"
      @move="menuSort.move"
      @contextmenu="openContextMenu"
    >
      <template #brand="{ collapsed: brandCollapsed }">
        <Logo :collapsed="brandCollapsed" />
      </template>
    </ShellSidebar>

    <div class="app-main">
      <ShellHeader
        :header-contributions="headerContributions"
        :collapsed="collapsed"
        :is-mobile="isMobile"
        :fullscreen="fullscreen"
        :show-breadcrumb="settings.showBreadcrumb"
        :menu-mode="menuMode"
        :menu-items="menuItems"
        :route-path="route.path"
        :route-full-path="route.fullPath"
        :page-title="pageTitle"
        :agent-identity="agentIdentity"
        @toggle-menu="toggleMenu"
        @toggle-fullscreen="toggleFullscreen"
        @open-settings="openSettings()"
        @select="(id: string) => router.push(id)"
        @contextmenu="openContextMenu"
      />

      <TagsView
        v-if="settings.showTagsView"
        :tabs="tabs"
        :pinned-key="tabKeyOf(homePage?.path)"
        :show-icons="settings.showTagsIcon"
        :active-key="tabKeyOf(route.path)"
        :icon-for="iconFor"
        :labels="tagsLabels"
        @close="closeTab"
        @action="handleTabAction"
      />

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
    <SettingsDrawer v-if="settingsOpened" v-model="settingsVisible" :initial-section="settingsTab" />
    <component
      v-for="contribution of overlayContributions"
      :is="contribution.component"
      :key="contribution.id"
    />
    <component
      :is="sidebarMenuAdmin"
      v-if="sidebarMenuAdmin"
      ref="sidebarMenuAdminRef"
      :on-saved="reloadNavigation"
    />
  </div>
</template>
