<script setup lang="ts">
import { UiIcon, UiAlert, UiButton, UiSkeleton } from '@zjarlin/ui-overlay'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon } from '@zjarlin/ui-icon/icon'
import { menuModeForViewport } from './menuMode'
import { isHeaderOverlay, isHeaderVisible } from './headerVisibility'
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
import MenuTreeEditor from './MenuTreeEditor.vue'
import { usePageTabs } from './usePageTabs.ts'
import Contribution from './Contribution.vue'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import { buildShellMenu, shellMenuPages, shellNavigationItems } from './menu'
import type { MenuTreeNode } from './menu-admin'
import { menuTreeOf } from './menu-admin'
import { t } from './menuIcons'
import { applyViewOverrides, filterViewPermissions } from '../views/model'
import type { ViewsService } from '../views'

/** 导航图标名原样交给 `Icon` 解析（无头短名 / 兼容 `ep:*` / `svg-icon:*`）；空值不画。 */
const iconFallback = (name?: string) => name?.trim() || undefined

const route = useRoute()
const router = useRouter()
const settings = service<Settings>('std:settings')
const { tabsKey } = service<Session>('std:auth')
const { pages, slots } = service<Registry>('std:layout')
const { loader, data, error, refresh } = service<MarketService>('std:market')
const isMobile = useIsMobile()
const props = defineProps<{ bare?: boolean }>()
const mobileMenuOpen = ref(false)
const pending = computed(() => loader.loading.value || !data.value)
const views = service<ViewsService>('std:views')
const runtimeMode = computed(() => route.query.mode === 'run')
const menuEditor = ref<{ open: (node: MenuTreeNode) => void }>()
const session = service<Session>('std:auth')
const effectivePages = computed(() => filterViewPermissions(
  applyViewOverrides(Array.from(pages.values()), views.overrides.value),
  views.permissions.value,
))
const visiblePages = computed(() => runtimeMode.value ? effectivePages.value.filter((page) => page.id === 'scada' || page.id === 'scada-startup') : effectivePages.value)
const allPages = computed(() =>
  visiblePages.value
    .filter((page) => page.slot === undefined)
    .map((page) => ({ page, path: resolvePagePath(page), title: page.title, icon: page.icon || 'document' })),
)
const menu = computed(() => shellMenuPages(visiblePages.value).map((page) => ({
  path: page.path,
  title: page.title,
  icon: page.icon || 'document',
})))
const navigation = computed(() => buildShellMenu(visiblePages.value))
const menuItems = computed(() => shellNavigationItems(navigation.value))
const menuMode = computed(() => menuModeForViewport(settings.menuMode, isMobile.value))
const collapsed = computed(() => settings.collapsed && !isMobile.value)
const autoHideHeader = computed(() => settings.autoHideHeader && !isMobile.value)
const headerDock = ref<HTMLElement>()
const revealHeaderButton = ref<HTMLButtonElement>()
const headerPointerInside = ref(false)
const headerFocusInside = ref(false)
const headerManualReveal = ref(false)
const headerVisible = computed(() => isHeaderVisible({
  collapsed: settings.headerCollapsed,
  autoHide: settings.autoHideHeader,
  mobile: isMobile.value,
  pointerInside: headerPointerInside.value,
  focusInside: headerFocusInside.value,
  manualReveal: headerManualReveal.value,
}))
const headerOverlay = computed(() => isHeaderOverlay({
  collapsed: settings.headerCollapsed,
  autoHide: settings.autoHideHeader,
  mobile: isMobile.value,
}))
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

function focusIsVisible(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.matches(':focus-visible')
}

function enterHeader() {
  headerPointerInside.value = true
}

function leaveHeader() {
  headerPointerInside.value = false
  if (!headerFocusInside.value) {
    headerManualReveal.value = false
  }
}

function handleHeaderFocusIn(event: FocusEvent) {
  if (headerDock.value?.querySelector('.app-header')?.contains(event.target as Node)
    && focusIsVisible(event.target)) {
    headerFocusInside.value = true
  }
}

function handleHeaderFocusOut(event: FocusEvent) {
  const next = event.relatedTarget
  const staysInHeader = next instanceof HTMLElement
    && Boolean(next.closest('.app-header'))
    && focusIsVisible(next)
  if (staysInHeader) {
    return
  }
  headerFocusInside.value = false
  if (!headerPointerInside.value) {
    headerManualReveal.value = false
  }
}

async function collapseHeader() {
  const restoreFocus = focusIsVisible(document.activeElement)
  settings.headerCollapsed = true
  headerManualReveal.value = false
  if (restoreFocus) {
    await nextTick()
    revealHeaderButton.value?.focus({ preventScroll: true })
  }
}

async function expandHeader() {
  const restoreFocus = focusIsVisible(document.activeElement)
  settings.headerCollapsed = false
  headerManualReveal.value = true
  await nextTick()
  if (restoreFocus || autoHideHeader.value) {
    headerDock.value?.querySelector<HTMLElement>('.header-collapse-button')?.focus({ preventScroll: true })
  }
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

/** 菜单右键：有管理权限时弹编辑层并接管默认菜单，否则放行（壳会显示浏览器原生菜单）。 */
function openMenuContext(item: NavigationItem, event: MouseEvent): void {
  if (!session.isAdmin.value && !(session.principal.value?.permissions ?? []).includes('system:menu:update')) {
    return
  }
  const node = menuNodeOf(item)
  if (!node) return
  event.preventDefault()
  menuEditor.value?.open(node)
}

/** 右键命中的导航项 → 菜单树节点；目录本身没有实体身份，取第一个可编辑子项。 */
function menuNodeOf(item: NavigationItem): MenuTreeNode | undefined {
  const tree = menuTreeOf(Array.from(pages.values()), views.overrides.value)
  const findLeaf = (nodes: readonly MenuTreeNode[], id: string): MenuTreeNode | undefined => {
    for (const node of nodes) {
      if (node.key === id) return node
      if (node.children?.length) {
        const found = findLeaf(node.children, id)
        if (found) return found
      }
    }
    return undefined
  }
  const self = findLeaf(tree, item.id)
  if (self && !self.directory) return self
  // 目录节点：落到树里的同名分组，取其第一个叶子节点。
  const firstEditable = (nodes: readonly MenuTreeNode[]): MenuTreeNode | undefined => {
    for (const node of nodes) {
      if (!node.directory) return node
      const first = node.children?.length ? firstEditable(node.children) : undefined
      if (first) return first
    }
    return undefined
  }
  const walk = (nodes: readonly MenuTreeNode[]): MenuTreeNode | undefined => {
    for (const node of nodes) {
      if (node.directory && node.label === item.label) {
        const first = firstEditable(node.children ?? [])
        if (first) return first
      }
      if (node.children?.length) {
        const found = walk(node.children)
        if (found) return found
      }
    }
    return undefined
  }
  return walk(tree)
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
watch(() => settings.autoHideHeader, () => {
  headerManualReveal.value = false
})
</script>
<template>
  <div
    class="studio-shell flex min-w-0 flex-col h-dvh"
    :class="{ compact: settings.compact, 'is-bare': props.bare }"
    :data-menu-mode="menuMode"
  >
    <div v-if="!props.bare && isMobile && mobileMenuOpen" class="flex fixed inset-0 z-50">
      <ShellSidebar
        :items="menuItems"
        :active-path="route.path"
        :collapsed="false"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        :icon-for="iconFallback"
        @select="selectPage"
        @contextmenu="openMenuContext"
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
        v-if="!props.bare && !isMobile && menuMode === 'columns'"
        :items="menuItems"
        :active-path="route.path"
        :collapsed="collapsed"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        menu-roots-label="一级菜单"
        :icon-for="iconFallback"
        @select="selectPage"
        @expand="expandColumns"
        @contextmenu="openMenuContext"
      >
        <template #brand="{ collapsed: brandCollapsed }">
          <ShellBrand :collapsed="brandCollapsed" />
        </template>
      </ShellColumnsSidebar>
      <ShellSidebar
        v-else-if="!props.bare && !isMobile && menuMode === 'side'"
        :items="menuItems"
        :active-path="route.path"
        :collapsed="collapsed"
        :show-logo="settings.showLogo"
        :unique-opened="settings.uniqueOpened"
        navigation-label="工作台导航"
        :icon-for="iconFallback"
        @select="selectPage"
        @contextmenu="openMenuContext"
      >
        <template #brand="{ collapsed: brandCollapsed }">
          <ShellBrand :collapsed="brandCollapsed" />
        </template>
      </ShellSidebar>
      <div class="flex min-w-0 flex-1 flex-col">
        <div
          v-if="!props.bare"
          ref="headerDock"
          class="shell-header-dock"
          :class="{
            'is-overlay': headerOverlay,
            'is-hidden': !headerVisible,
          }"
          @mouseenter="enterHeader"
          @mouseleave="leaveHeader"
          @focusin="handleHeaderFocusIn"
          @focusout="handleHeaderFocusOut"
        >
          <div
            v-if="autoHideHeader && !settings.headerCollapsed"
            class="shell-header-hotspot"
            aria-hidden="true"
          />
          <!-- 展开按钮与顶栏里的收起按钮同点同位：收起后鼠标不用挪动就能再点开。 -->
          <button
            v-if="!headerVisible"
            ref="revealHeaderButton"
            type="button"
            class="icon-button shell-header-reveal"
            aria-label="展开顶部工具条"
            title="展开顶部工具条"
            @click="expandHeader"
          >
            <UiIcon><Icon name="ep:arrow-down" /></UiIcon>
          </button>
          <div v-show="headerVisible" class="shell-header-content">
            <ShellHeader
              :menu="navigation"
              :menu-items="menuItems"
              :menu-mode="menuMode"
              :collapsed="collapsed"
              :show-breadcrumb="settings.showBreadcrumb"
              :is-mobile="isMobile"
              @toggle-menu="toggleMenu"
              @collapse-header="collapseHeader"
              @contextmenu="openMenuContext"
            />
          </div>
        </div>
        <TagsView
          v-if="!props.bare && settings.showTagsView"
          :tabs="tabs"
          :pinned-key="home?.path"
          :active-key="route.path"
          :show-icons="settings.showTagsIcon"
          :icon-for="iconFallback"
          :labels="tagsLabels"
          @close="closeTab"
          @action="handleTabAction"
        />
        <template v-for="[key, entry] in slots" :key="key">
          <Contribution v-if="!props.bare && entry.slot !== 'header'" :entry="entry" />
        </template>
        <main id="content" ref="content" class="min-h-0 flex-1 overflow-auto">
          <UiAlert v-if="error" type="error" :closable="false">
            {{ error }} <UiButton @click="refresh()">重试</UiButton>
          </UiAlert>
          <UiSkeleton v-if="pending && (!pages.has('') || route.path !== '/')" :rows="5" animated />
          <div v-else-if="!pages.size" class="grid min-h-full place-items-center text-sm text-body">
            正在装载业务插件…
          </div>
          <RouterView v-else :key="refreshVersion" />
        </main>
      </div>
    </div>
    <MenuTreeEditor
      ref="menuEditor"
      :entries="Array.from(pages.values())"
      :views="views"
      :on-saved="views.refresh"
    />
  </div>
</template>
