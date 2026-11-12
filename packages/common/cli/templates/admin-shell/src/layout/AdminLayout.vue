<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Expand, Fold, FullScreen, Moon, Setting, Sunny } from '@element-plus/icons-vue'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'
import { homePage } from '@/router'
import { useMenuNavigation } from '@/features/navigation/useMenuNavigation'
import { getNoCachePaths, menuAccessPending, menuAssemblyError } from '@/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@/features/navigation/events'
import UserMenu from './UserMenu.vue'
import { NavigationMenu, type NavigationItem as MenuItem } from '@ui-kit/components/NavigationMenu'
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
import { iconFor } from './menuIcons'
import Logo from './Logo.vue'
import SettingsDrawer from './SettingsDrawer.vue'
import { PageAgent, providePageAgent } from '@zjarlin/page-agent'
import { getSessionState } from '@/utils/auth'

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
const settingsVisible = ref(false)
const mobileMenuOpen = ref(false)
const isMobile = ref(false)
const fullscreen = ref(false)
const refreshVersion = ref(0)
const collapsed = computed(() => settings.collapsed && !isMobile.value)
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
  return `${String(route.name)}:${cacheKeyOf(route.path, route.query, keys)}:${refreshVersion}`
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
    mobileMenuOpen.value = false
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

const toggleMenu = () => {
  if (isMobile.value) {
    mobileMenuOpen.value = !mobileMenuOpen.value
    return
  }
  settings.collapsed = !settings.collapsed
}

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
  tabs.value = applyTabCommand(
    tabs.value,
    command,
    key,
    tabKeyOf(homePage.value?.path)
  )
  const activeKey = tabKeyOf(route.path)
  if (!tabs.value.some((tab) => tab.key === activeKey)) {
    void router.push(tabs.value.at(-1)?.path || '/')
  }
}

const toggleFullscreen = async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  await document.documentElement.requestFullscreen()
}

const updateViewport = () => {
  isMobile.value = window.matchMedia('(max-width: 767px)').matches
}
const updateFullscreen = () => {
  fullscreen.value = Boolean(document.fullscreenElement)
}
const closeMobileMenu = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    mobileMenuOpen.value = false
  }
}

onMounted(() => {
  refreshNavigationInBackground()
  window.addEventListener(MENUS_CHANGED_EVENT, refreshNavigationInBackground)
  updateViewport()
  window.addEventListener('resize', updateViewport)
  window.addEventListener('keydown', closeMobileMenu)
  document.addEventListener('fullscreenchange', updateFullscreen)
})
onBeforeUnmount(() => {
  window.removeEventListener(MENUS_CHANGED_EVENT, refreshNavigationInBackground)
  window.removeEventListener('resize', updateViewport)
  window.removeEventListener('keydown', closeMobileMenu)
  document.removeEventListener('fullscreenchange', updateFullscreen)
})
</script>

<template>
  <div class="admin-layout" :class="{ 'is-collapsed': collapsed, 'menu-open': mobileMenuOpen }">
    <a class="skip-link" href="#main-content">{{ t('app.skipContent') }}</a>
    <button
      v-if="isMobile && mobileMenuOpen"
      class="menu-backdrop"
      :aria-label="t('app.closeMenu')"
      @click="mobileMenuOpen = false"
    />
    <aside class="app-sidebar" :inert="isMobile && !mobileMenuOpen">
      <Logo v-if="settings.showLogo" :collapsed="collapsed" />
      <nav :aria-label="t('app.navigation')" class="app-navigation">
        <NavigationMenu
          :items="menuItems"
          :active-id="route.path"
          :collapsed="collapsed"
          :unique-opened="settings.uniqueOpened"
          @select="(id: string) => router.push(id)"
        >
          <template #icon="{ item }">
            <ElIcon :size="16"><component :is="iconFor(item.icon)" /></ElIcon>
          </template>
        </NavigationMenu>
      </nav>
    </aside>

    <div class="app-main">
      <header class="app-tool-header">
        <div class="header-navigation">
          <button class="icon-button" :aria-label="t('app.menu')" @click="toggleMenu">
            <ElIcon><Expand v-if="collapsed" /><Fold v-else /></ElIcon>
          </button>
          <ElBreadcrumb v-if="settings.showBreadcrumb" separator="/" class="app-breadcrumb">
            <ElBreadcrumbItem :to="{ path: homePage?.path ?? '/' }"
              ><ElIcon class="breadcrumb-icon"
                ><component :is="iconFor(homePage?.icon || 'home')" /></ElIcon
              >{{ t(homePage?.title || 'app.home') }}</ElBreadcrumbItem
            >
            <ElBreadcrumbItem v-if="pageGroup">{{ pageGroup }}</ElBreadcrumbItem>
            <ElBreadcrumbItem v-if="route.path !== homePage?.path">{{
              pageTitle
            }}</ElBreadcrumbItem>
          </ElBreadcrumb>
        </div>
        <div class="header-actions">
          <button
            class="icon-button"
            :aria-label="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
            :title="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
            @click="settings.dark = !settings.dark"
          >
            <ElIcon><Sunny v-if="settings.dark" /><Moon v-else /></ElIcon>
          </button>
          <button
            v-if="!isMobile"
            class="icon-button"
            :aria-label="t(fullscreen ? 'app.exitFullscreen' : 'app.fullscreen')"
            :title="t(fullscreen ? 'app.exitFullscreen' : 'app.fullscreen')"
            @click="toggleFullscreen"
          >
            <ElIcon><FullScreen /></ElIcon>
          </button>
          <button
            class="icon-button settings-button"
            :aria-label="t('app.settings')"
            :title="t('app.settings')"
            @click="settingsVisible = true"
          >
            <ElIcon><Setting /></ElIcon>
          </button>
          <UserMenu />
        </div>
      </header>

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
      <footer v-if="settings.showFooter" class="app-footer">
        {{ settings.footer }} · © {{ new Date().getFullYear() }} {{ title }}
      </footer>
    </div>
    <PageAgent
      :scope-key="route.fullPath"
      :identity-key="agentIdentity"
      :page-title="pageTitle"
      :context="{ path: route.path }"
    />
    <SettingsDrawer v-model="settingsVisible" />
  </div>
</template>
