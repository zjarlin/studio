<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'
import { homePage } from '@/router'
import { useMenuNavigation } from '@/features/navigation/useMenuNavigation'
import { getNoCachePaths, menuAccessPending, menuAssemblyError } from '@/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@/features/navigation/events'
import type { NavigationItem as MenuItem } from '@ui-kit/components/NavigationMenu'
import TagsView from './TagsView.vue'
import {
  applyTabCommand,
  cacheKeyOf,
  cacheQueryKeysOf,
  closeTab as closeTabOf,
  tabKeyOf,
  upsertTab,
  withPinnedHome
} from './pageTabs.mjs'
import SettingsDrawer from './SettingsDrawer.vue'
import { providePageAgent } from '@zjarlin/page-agent'
import { getSessionState } from '@/utils/auth'
// 壳的四块结构各自一个文件：侧栏 / 顶栏 / 页脚只负责渲染，状态收在这里与 useShellLayout。
import ShellSidebar from './ShellSidebar.vue'
import ShellHeader from './ShellHeader.vue'
import ShellFooter from './ShellFooter.vue'
import { useShellLayout } from './useShellLayout'

interface PageTab {
  /** 页签身份：路由路径。页面内部 query 变化只更新落点，不再新开页签。 */
  key: string
  /** 该页签最近一次落点（含 query），点页签回到这里。 */
  path: string
  title: string
  icon: string
}

const { navigation, navigationError, refreshNavigation } = useMenuNavigation()
// 侧栏菜单的唯一实现在 @ui-kit/components/NavigationMenu：它只认 { id,label,icon,children }，
// 图标由宿主的 #icon 插槽提供（不把图标库绑进公共组件）。这里把路由导航树映射成菜单项。
const toMenuItem = (item: (typeof navigation.value)[number]): MenuItem => ({
  id: item.path,
  label: item.title,
  icon: item.icon,
  ...(item.children?.length ? { children: item.children.map(toMenuItem) } : {})
})
const menuItems = computed<MenuItem[]>(() => navigation.value.map(toMenuItem))
const refreshNavigationInBackground = () => {
  void refreshNavigation()
}

providePageAgent()
const agentIdentity = computed(() => {
  const session = getSessionState()
  return [appConfig.appId, session.userId, session.tenantId].join(':')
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
    !(route.name === 'not-found' && menuAssemblyError.value)
)
const title = computed(() => settings.title.trim() || appConfig.title)
// 兜底路由在菜单装配完成前只是占位：标题不能先写「页面未找到」，
// 否则浏览器标签页 / 面包屑也会跟着闪一次 404 文案。
const pageTitle = computed(() => {
  if (route.name === 'not-found') {
    if (menuAccessPending.value) return t('app.pageLoading')
    // 装配失败时兜底路由渲染的是错误态，标题也不能写成「页面未找到」。
    if (menuAssemblyError.value) return t('app.navigationFailed')
  }
  return t(String(route.meta.titleKey || 'app.home'))
})
const { collapsed, isMobile, mobileMenuOpen, fullscreen, toggleMenu, toggleFullscreen, closeMobileMenu } =
  useShellLayout()
const settingsVisible = ref(false)
const refreshVersion = ref(0)
const tabs = ref<PageTab[]>([])
watch(
  homePage,
  (home, previous) => {
    tabs.value = withPinnedHome(
      tabs.value,
      home ? { path: home.path, title: t(home.title), icon: home.icon } : null,
      previous ? { path: previous.path } : null
    )
  },
  { immediate: true }
)
const pageGroup = computed(() => (route.meta.group ? t(`app.${route.meta.group}`) : ''))
const isSystemPage = computed(() => ['system', 'infra'].includes(String(route.meta.group)))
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
  return `${String(route.name)}:${cacheKeyOf(route.path, route.query, keys)}:${refreshVersion.value}`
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

provide('openSettings', () => {
  settingsVisible.value = true
})

// 必须同时盯 route.name：菜单路由是异步装配的，直接访问深层地址时首帧先命中兜底路由，
// 装配完成后 path/fullPath 没变、只有 name 与 meta 变了 —— 只盯 fullPath 会让
// 「刷新后页签消失，再点一下才出现」。
watch(
  [() => route.fullPath, () => route.name],
  () => {
    closeMobileMenu()
    if (!route.name || route.name === 'not-found' || (route.meta.hidden && !route.meta.showTab)) {
      return
    }
    tabs.value = upsertTab(tabs.value, {
      key: tabKeyOf(route.path),
      path: route.fullPath,
      title: pageTitle.value,
      icon: String(route.meta.icon || 'page')
    })
  },
  { immediate: true }
)

watch(
  [title, pageTitle],
  () => {
    document.title = `${pageTitle.value} - ${title.value}`
  },
  { immediate: true }
)

const closeTab = (key: string) => {
  const activeKey = tabKeyOf(route.path)
  const { tabs: next, next: fallback } = closeTabOf(tabs.value, key)
  tabs.value = next
  if (activeKey === key) {
    void router.push(fallback?.path || '/')
  }
}

const handleTabAction = (command: string, key: string) => {
  if (command === 'refresh') {
    refreshVersion.value += 1
    const tab = tabs.value.find((item) => item.key === key)
    void router.push(tab?.path || route.fullPath)
    return
  }
  if (command === 'closeCurrent') {
    closeTab(key)
    return
  }
  tabs.value = applyTabCommand(tabs.value, command, key, tabKeyOf(homePage.value?.path))
  const activeKey = tabKeyOf(route.path)
  if (!tabs.value.some((tab) => tab.key === activeKey)) {
    void router.push(tabs.value.at(-1)?.path || '/')
  }
}

onMounted(() => {
  refreshNavigationInBackground()
  window.addEventListener(MENUS_CHANGED_EVENT, refreshNavigationInBackground)
})
onBeforeUnmount(() => {
  window.removeEventListener(MENUS_CHANGED_EVENT, refreshNavigationInBackground)
})
</script>

<template>
  <div class="admin-layout" :class="{ 'is-collapsed': collapsed, 'menu-open': mobileMenuOpen }">
    <a class="skip-link" href="#main-content">{{ t('app.skipContent') }}</a>
    <button
      v-if="isMobile && mobileMenuOpen"
      class="menu-backdrop"
      :aria-label="t('app.closeMenu')"
      @click="closeMobileMenu"
    />
    <ShellSidebar
      :items="menuItems"
      :active-path="route.path"
      :collapsed="collapsed"
      :inert="isMobile && !mobileMenuOpen"
      @select="(id: string) => router.push(id)"
    />

    <div class="app-main">
      <ShellHeader
        :collapsed="collapsed"
        :is-mobile="isMobile"
        :fullscreen="fullscreen"
        :show-breadcrumb="settings.showBreadcrumb"
        :route-path="route.path"
        :route-full-path="route.fullPath"
        :page-title="pageTitle"
        :page-group="pageGroup"
        :agent-identity="agentIdentity"
        @toggle-menu="toggleMenu"
        @toggle-fullscreen="toggleFullscreen"
        @open-settings="settingsVisible = true"
      />

      <TagsView
        v-if="settings.showTagsView"
        :tabs="tabs"
        :pinned-key="tabKeyOf(homePage?.path)"
        :show-icons="settings.showTagsIcon"
        :active-key="tabKeyOf(route.path)"
        @close="closeTab"
        @action="handleTabAction"
      />

      <main id="main-content" class="app-content" tabindex="-1">
        <ElAlert v-if="showNavigationAlert" :title="navigationError" type="error" :closable="false">
          <ElButton text @click="refreshNavigation">{{ t('app.retryNavigation') }}</ElButton>
        </ElAlert>
        <ElAlert
          v-if="isSystemPage && appConfig.dataMode === 'demo'"
          class="system-demo-notice"
          :title="t('system.demoNotice')"
          type="info"
          :closable="false"
          show-icon
        />
        <RouterView v-slot="{ Component }">
          <KeepAlive :max="12">
            <component :is="Component" v-if="cacheablePage" :key="pageCacheKey(Component)" />
          </KeepAlive>
          <component :is="Component" v-if="!cacheablePage" :key="pageCacheKey(Component)" />
        </RouterView>
      </main>
      <ShellFooter v-if="settings.showFooter" :footer="settings.footer" :title="title" />
    </div>
    <SettingsDrawer v-model="settingsVisible" />
  </div>
</template>
