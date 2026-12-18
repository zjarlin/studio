<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { menuModeForViewport } from './menuMode'
import ShellColumnsSidebar from './ShellColumnsSidebar.vue'
import ShellSidebar from './ShellSidebar.vue'
import { useIsMobile } from '@zjarlin/ui-ports/host/viewport'
import { resolvePagePath, service, type Registry } from '../../kernel/registry'
import type { Settings } from '../settings'
import { appTitle } from '../settings/brand'
import type { Session } from '../auth'
import type { MarketService } from '../marketplace'
import ShellBrand from './ShellBrand.vue'
import ShellHeader from './ShellHeader.vue'
import TagsView from './TagsView.vue'
import { usePageTabs } from './usePageTabs.ts'
import Contribution from './Contribution.vue'
import { buildShellMenu, shellMenuPages, shellNavigationItems } from './menu'
import { iconFor, t } from './menuIcons'
import { applyViewOverrides, filterViewPermissions } from '../views/model'
import type { ViewsService } from '../views'

const route = useRoute()
const router = useRouter()
const settings = service<Settings>('std:settings')
const { tabsKey } = service<Session>('std:auth')
const { pages, slots } = service<Registry>('std:layout')
const { loader, data, error, refresh } = service<MarketService>('std:market')
const isMobile = useIsMobile()
const mobileMenuOpen = ref(false)
const pending = computed(() => loader.loading.value || !data.value)
const views = service<ViewsService>('std:views')
const effectivePages = computed(() => filterViewPermissions(
  applyViewOverrides(Array.from(pages.values()), views.overrides.value),
  views.permissions.value,
))
const allPages = computed(() =>
  effectivePages.value
    .filter((page) => page.slot === undefined)
    .map((page) => ({ page, path: resolvePagePath(page), title: page.title, icon: page.icon || 'page' })),
)
const menu = computed(() => shellMenuPages(effectivePages.value).map((page) => ({
  path: page.path,
  title: page.title,
  icon: page.icon || 'page',
})))
const navigation = computed(() => buildShellMenu(effectivePages.value))
const menuItems = computed(() => shellNavigationItems(navigation.value))
const menuMode = computed(() => menuModeForViewport(settings.menuMode, isMobile.value))
const collapsed = computed(() => settings.collapsed && !isMobile.value)
const current = computed(() =>
  allPages.value.find((page) => page.path === route.path)
  ?? menu.value.find((page) => page.path === route.path),
)
const home = computed(() => menu.value[0] || null)
const tagsLabels = {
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
    closeAll: t('tabs.closeAll'),
  },
}
const content = ref<HTMLElement>()
const { tabs, refreshVersion, closeTab, handleTabAction } = usePageTabs({
  route,
  router,
  home,
  storageKey: tabsKey.value,
  pageTitle: () => current.value?.title || '',
  onRouteChange: () => {
    content.value?.scrollTo(0, 0)
  },
})

function closeMobileMenu() {
  mobileMenuOpen.value = false
}

function toggleMenu() {
  if (isMobile.value) {
    mobileMenuOpen.value = !mobileMenuOpen.value
    return
  }
  settings.collapsed = !settings.collapsed
}

function selectPage(path: string) {
  closeMobileMenu()
  void router.push(path)
}

function expandColumns() {
  settings.collapsed = false
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    closeMobileMenu()
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))

watch(
  [home, pending, () => route.path],
  ([first, loading, path]) => {
    if (!loading && path === '/' && first && first.path !== '/') {
      void router.replace(first.path)
    }
  },
  { immediate: true },
)
watch(
  [menu, pending],
  () => {
    if (pending.value) {
      return
    }
    tabs.value = tabs.value.filter((tab) => allPages.value.some((entry) => entry.path === tab.key))
  },
  { immediate: true },
)
watch(
  [current, () => settings.title],
  ([page]) => {
    document.title = `${page?.title || '工作台'} · ${appTitle(settings)}`
  },
  { immediate: true },
)
watch(
  () => route.fullPath,
  closeMobileMenu,
)
watch(isMobile, (mobile) => {
  if (!mobile) {
    closeMobileMenu()
  }
})
</script>
<template>
  <div
    class="studio-shell flex min-w-0 flex-col h-dvh"
    :class="{ compact: settings.compact }"
    :data-menu-mode="menuMode"
  >
    <div v-if="isMobile && mobileMenuOpen" class="flex fixed inset-0 z-50">
      <ShellSidebar
        :items="menuItems"
        :active-path="route.path"
        :collapsed="false"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        :icon-for="iconFor"
        @select="selectPage"
      >
        <template #brand="{ collapsed: brandCollapsed }">
          <ShellBrand :collapsed="brandCollapsed" />
        </template>
      </ShellSidebar>
      <button
        type="button"
        class="flex-1 border-0 bg-black/35"
        aria-label="关闭菜单"
        @click="closeMobileMenu"
      />
    </div>
    <div class="flex min-h-0 flex-1">
      <ShellColumnsSidebar
        v-if="!isMobile && menuMode === 'columns'"
        :items="menuItems"
        :active-path="route.path"
        :collapsed="collapsed"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        menu-roots-label="一级菜单"
        :icon-for="iconFor"
        @select="selectPage"
        @expand="expandColumns"
      >
        <template #brand="{ collapsed: brandCollapsed }">
          <ShellBrand :collapsed="brandCollapsed" />
        </template>
      </ShellColumnsSidebar>
      <ShellSidebar
        v-else-if="!isMobile && menuMode === 'side'"
        :items="menuItems"
        :active-path="route.path"
        :collapsed="collapsed"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        :icon-for="iconFor"
        @select="selectPage"
      >
        <template #brand="{ collapsed: brandCollapsed }">
          <ShellBrand :collapsed="brandCollapsed" />
        </template>
      </ShellSidebar>
      <div class="flex min-w-0 flex-1 flex-col">
        <ShellHeader
          :menu="navigation"
          :menu-items="menuItems"
          :menu-mode="menuMode"
          :collapsed="collapsed"
          :show-breadcrumb="settings.showBreadcrumb"
          :is-mobile="isMobile"
          @toggle-menu="toggleMenu"
        />
        <TagsView
          v-if="settings.showTagsView"
          :tabs="tabs"
          :pinned-key="home?.path"
          :active-key="route.path"
          :show-icons="settings.showTagsIcon"
          :icon-for="iconFor"
          :labels="tagsLabels"
          @close="closeTab"
          @action="handleTabAction"
        />
        <template v-for="[key, entry] in slots" :key="key">
          <Contribution v-if="entry.slot !== 'header'" :entry="entry" />
        </template>
        <main id="content" ref="content" class="min-h-0 flex-1 overflow-auto">
          <ElAlert v-if="error" type="error" :closable="false">
            {{ error }} <ElButton @click="refresh()">重试</ElButton>
          </ElAlert>
          <ElSkeleton v-if="pending && (!pages.has('') || route.path !== '/')" :rows="5" animated />
          <RouterView v-else :key="refreshVersion" />
        </main>
      </div>
    </div>
  </div>
</template>
