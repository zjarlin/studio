<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Expand, Fold, FullScreen, Moon, Setting, Sunny } from '@element-plus/icons-vue'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'
import { homePage } from '@/router'
import { useMenuNavigation } from '@/features/navigation/useMenuNavigation'
import { getNoCachePaths } from '@/features/navigation/access'
import { MENUS_CHANGED_EVENT } from '@/features/navigation/events'
import UserMenu from './UserMenu.vue'
import { NavigationMenu, type NavigationItem as MenuItem } from '@ui-kit/components/NavigationMenu'
import TagsView from './TagsView.vue'
import { iconFor } from './menuIcons'
import Logo from './Logo.vue'
import SettingsDrawer from './SettingsDrawer.vue'

interface PageTab {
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

const route = useRoute()
const router = useRouter()
const title = computed(() => settings.title.trim() || appConfig.title)
const pageTitle = computed(() => t(String(route.meta.titleKey || 'app.home')))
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
    tabs.value = tabs.value.filter((tab) => tab.path !== previous?.path && tab.path !== home?.path)
    if (home) tabs.value.unshift({ ...home, title: t(home.title) })
  },
  { immediate: true }
)
const pageGroup = computed(() => (route.meta.group ? t(`app.${route.meta.group}`) : ''))
const isSystemPage = computed(() => ['system', 'infra'].includes(String(route.meta.group)))
// 菜单缓存遵循界面配置，个人中心作为壳入口保留缓存。
const cacheablePage = computed(() => {
  if (route.path === '/user/profile') {
    return true
  }
  return !getNoCachePaths().has(route.matched.at(-1)?.path ?? route.path)
})

provide('openSettings', () => {
  settingsVisible.value = true
})

watch(
  () => route.fullPath,
  () => {
    mobileMenuOpen.value = false
    if (
      !route.name ||
      (route.meta.hidden && !route.meta.showTab) ||
      tabs.value.some((tab) => tab.path === route.fullPath)
    ) {
      return
    }
    tabs.value.push({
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

const closeTab = (path: string) => {
  const index = tabs.value.findIndex((tab) => tab.path === path)
  tabs.value = tabs.value.filter((tab) => tab.path !== path)
  if (route.fullPath === path) {
    const nextTab = tabs.value[Math.max(index - 1, 0)]
    void router.push(nextTab?.path || '/')
  }
}

const handleTabAction = (command: string, path: string) => {
  if (command === 'refresh') {
    refreshVersion.value += 1
    void router.push(path)
    return
  }
  if (command === 'closeCurrent') {
    closeTab(path)
    return
  }
  const selected = tabs.value.findIndex((tab) => tab.path === path)
  tabs.value = tabs.value.filter((tab, index) => {
    if (tab.path === homePage.value?.path) return true
    if (command === 'closeOther') return tab.path === path
    if (command === 'closeLeft') return index >= selected
    if (command === 'closeRight') return index <= selected
    return command !== 'closeAll'
  })
  if (!tabs.value.some((tab) => tab.path === route.fullPath)) {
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
        :pinned-path="homePage?.path"
        :show-icons="settings.showTagsIcon"
        :active-path="route.fullPath"
        @close="closeTab"
        @action="handleTabAction"
      />

      <main id="main-content" class="app-content" tabindex="-1">
        <ElAlert v-if="navigationError" :title="navigationError" type="error" :closable="false">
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
            <component
              :is="Component"
              v-if="cacheablePage"
              :key="`${String(route.name)}:${route.fullPath}:${refreshVersion}`"
            />
          </KeepAlive>
          <component
            :is="Component"
            v-if="!cacheablePage"
            :key="`${String(route.name)}:${route.fullPath}:${refreshVersion}`"
          />
        </RouterView>
      </main>
      <footer v-if="settings.showFooter" class="app-footer">
        {{ settings.footer }} · © {{ new Date().getFullYear() }} {{ title }}
      </footer>
    </div>
    <SettingsDrawer v-model="settingsVisible" />
  </div>
</template>
