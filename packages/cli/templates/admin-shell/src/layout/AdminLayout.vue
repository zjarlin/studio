<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowRight,
  Close,
  Document,
  Expand,
  Fold,
  FullScreen,
  Grid,
  HomeFilled,
  Moon,
  RefreshRight,
  Setting,
  Sunny,
  Tickets
} from '@element-plus/icons-vue'
import { appConfig, settings } from '@/config'
import { t } from '@/locales'
import { navigation } from '@/router'
import Logo from './Logo.vue'
import SettingsDrawer from './SettingsDrawer.vue'

interface PageTab {
  path: string
  title: string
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
const tabs = ref<PageTab[]>([{ path: '/home', title: t('app.home') }])
const menuIcons = { home: HomeFilled, table: Grid, tree: Tickets, page: Document }

provide('openSettings', () => {
  settingsVisible.value = true
})

watch(
  () => route.fullPath,
  () => {
    mobileMenuOpen.value = false
    if (!route.name || route.meta.hidden || tabs.value.some((tab) => tab.path === route.fullPath)) {
      return
    }
    tabs.value.push({ path: route.fullPath, title: pageTitle.value })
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
    void router.push(nextTab?.path || '/home')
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
  updateViewport()
  window.addEventListener('resize', updateViewport)
  window.addEventListener('keydown', closeMobileMenu)
  document.addEventListener('fullscreenchange', updateFullscreen)
})
onBeforeUnmount(() => {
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
      <Logo :collapsed="collapsed" />
      <div class="sidebar-divider" />
      <p v-if="!collapsed" class="menu-section-title">{{ t('app.workspace') }}</p>
      <nav :aria-label="t('app.navigation')" class="app-navigation">
        <ElMenu
          :default-active="route.path"
          :collapse="collapsed"
          :collapse-transition="false"
          router
        >
          <ElMenuItem v-for="item in navigation" :key="item.path" :index="item.path">
            <ElIcon>
              <component :is="menuIcons[item.icon as keyof typeof menuIcons] || Document" />
            </ElIcon>
            <template #title>{{ item.title }}</template>
          </ElMenuItem>
        </ElMenu>
      </nav>
      <button
        class="sidebar-settings"
        :aria-label="t('app.settings')"
        :title="t('app.settings')"
        @click="settingsVisible = true"
      >
        <ElIcon><Setting /></ElIcon>
        <span v-if="!collapsed">{{ t('app.settings') }}</span>
        <ElIcon v-if="!collapsed" class="sidebar-settings-arrow"><ArrowRight /></ElIcon>
      </button>
    </aside>

    <div class="app-main">
      <header class="app-tool-header">
        <div class="header-navigation">
          <button class="icon-button" :aria-label="t('app.menu')" @click="toggleMenu">
            <ElIcon><Expand v-if="collapsed" /><Fold v-else /></ElIcon>
          </button>
          <ElBreadcrumb separator="/" class="app-breadcrumb">
            <ElBreadcrumbItem :to="{ path: '/home' }">{{ t('app.home') }}</ElBreadcrumbItem>
            <ElBreadcrumbItem v-if="route.path !== '/home'">{{ pageTitle }}</ElBreadcrumbItem>
          </ElBreadcrumb>
        </div>
        <div class="header-actions">
          <button
            class="icon-button"
            :aria-label="t('app.refresh')"
            :title="t('app.refresh')"
            @click="refreshVersion += 1"
          >
            <ElIcon><RefreshRight /></ElIcon>
          </button>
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
          <span class="header-app-name">{{ title }}</span>
        </div>
      </header>

      <nav v-if="settings.showTagsView" class="tags-view" :aria-label="t('app.tabs')">
        <div
          v-for="tab in tabs"
          :key="tab.path"
          class="page-tab"
          :class="{ 'is-active': route.fullPath === tab.path }"
        >
          <RouterLink
            :to="tab.path"
            :aria-current="route.fullPath === tab.path ? 'page' : undefined"
          >
            <span class="tab-indicator" />
            {{ tab.title }}
          </RouterLink>
          <button
            v-if="tab.path !== '/home'"
            :aria-label="`${t('app.closeTab')} ${tab.title}`"
            @click="closeTab(tab.path)"
          >
            <ElIcon><Close /></ElIcon>
          </button>
        </div>
      </nav>

      <main id="main-content" class="app-content" tabindex="-1">
        <RouterView v-slot="{ Component }">
          <KeepAlive :max="12">
            <component :is="Component" :key="`${route.fullPath}:${refreshVersion}`" />
          </KeepAlive>
        </RouterView>
      </main>
      <footer v-if="settings.showFooter" class="app-footer">
        {{ settings.footer }} · © {{ new Date().getFullYear() }} {{ title }}
      </footer>
    </div>
    <SettingsDrawer v-model="settingsVisible" />
  </div>
</template>
