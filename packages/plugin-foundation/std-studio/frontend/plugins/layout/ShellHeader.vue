<script setup lang="ts">
import { computed, defineAsyncComponent, defineComponent, h, ref, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UiMessage, UiDialog, UiForm, UiFormItem, UiSelect, UiOption, UiAlert, UiButton, UiInput, UiEmpty } from '@zjarlin/ui-overlay'
import { service, type Registry } from '../../kernel/registry'
import type { Session } from '../auth'
import type { Settings } from '../settings'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import type { MenuMode } from './menuMode'
import ShellHeaderBar from './ShellHeaderBar.vue'
import UserMenu from './UserMenu.vue'
import ShellIcon from './ShellIcon.vue'
import Contribution from './Contribution.vue'
import ShellBrand from './ShellBrand.vue'
import { flattenShellMenu, type ShellMenuItem } from './menu'
import { iconFor } from './menuIcons'
import { PageAgent, providePageAgent, type PageAgentService } from '@zjarlin/system-agent-ui/components/page-agent'
const props = defineProps<{
  menu: ShellMenuItem[]
  menuItems: NavigationItem[]
  menuMode: MenuMode
  collapsed: boolean
  showBreadcrumb: boolean
  isMobile: boolean
}>()
const emit = defineEmits<{ toggleMenu: []; collapseHeader: []; contextmenu: [item: NavigationItem, event: MouseEvent] }>()
const route = useRoute()
const router = useRouter()
const { slots } = service<Registry>('std:layout')
const { principal, isAdmin, switchTenant, request } = service<Session>('std:auth')
const settings = service<Settings>('std:settings')
/** 插件 SDK 注册与壳内助手共用同一份注册表；否则页面工具只写进插件服务，面板永远是空手。 */
const pageAgentService = service<PageAgentService>('std:page-agent')
providePageAgent(pageAgentService.registry)
/** 页面助手顶栏入口的图标：PageAgent 只认一个组件，这里把共用图标表包成无参数组件。 */
const PageAgentIcon = defineComponent({
  name: 'ShellPageAgentIcon',
  setup: () => () => h(ShellIcon, { name: 'agent' }),
})
const Accounts = defineAsyncComponent(() => import('../auth/Accounts.vue'))
const managing = ref(false)
const switching = ref(false)
const tenants = ref<{id:string;name:string}[]>([])
const target = ref('')
const pending = ref(false)
async function openSwitch() {
  switching.value = true
  target.value = principal.value?.tenant ?? ''
  try { tenants.value = await request('session/tenants') } catch (error) { UiMessage.error(String(error)) }
}
async function applySwitch() {
  if (!target.value || pending.value) { return }
  pending.value = true
  try { await switchTenant(target.value); location.reload() }
  catch (error) { UiMessage.error(String(error)) }
  finally { pending.value = false }
}
const account = computed(() => {
  const current = principal.value
  if (!current) return ''
  return current.anonymous === true
    ? `免登录 · ${current.tenant ?? 'default'}`
    : `${current.user} / ${current.tenant}`
})
const extraCommands = computed(() => isAdmin.value
  ? [
      { command: 'accounts', label: '账号管理', icon: 'ep:user' },
      { command: 'tenants', label: '访问租户', icon: 'ep:office-building' },
    ]
  : [])
function handleExtraCommand(command: string) {
  if (command === 'accounts') {
    managing.value = true
  } else if (command === 'tenants') {
    void openSwitch()
  }
}
const headerContributions = computed(() =>
  Array.from(slots.values()).filter((item) => item.slot === 'header'),
)
const searching = ref(false)
const term = ref('')
const leafMenus = computed(() => flattenShellMenu(props.menu))
const home = computed(() => {
  const first = leafMenus.value[0]
  return { path: first?.path || '/', title: first?.title || '首页', icon: 'home' }
})
const selectMenu = (path: string) => void router.push(path)
const matches = computed(() =>
  leafMenus.value.filter((item) => item.title.toLowerCase().includes(term.value.trim().toLowerCase())),
)
function submitSearch() {
  const first = matches.value[0]
  if (!first) return
  searching.value = false
  void router.push(first.path)
}
const currentPageTitle = computed(() => leafMenus.value.find((item) => item.path === route.path)?.title ?? '工作台')
const pageAgentIdentity = computed(() => `${principal.value?.tenant ?? ''}:${principal.value?.user ?? ''}`)
const pageAgentContext = computed(() => ({
  route: route.fullPath,
  page: route.path,
  title: currentPageTitle.value,
  tenant: principal.value?.tenant,
}))
// 壳使用 HttpOnly Cookie；同源请求不需要额外的认证头。
const pageAgentHeaders = () => ({})
const pageAgentPanelStyle = computed(() => ({
  '--page-agent-panel-top': settings.showTagsView
    ? 'calc(var(--top-tool-height, 40px) + var(--tags-view-height, 40px) + 12px + env(safe-area-inset-top, 0px))'
    : 'calc(var(--top-tool-height, 40px) + 12px + env(safe-area-inset-top, 0px))',
}))
const fullscreen = ref(false)
const canFullscreen = document.fullscreenEnabled
const sync = () => {
  fullscreen.value = !!document.fullscreenElement
}
onMounted(() => document.addEventListener('fullscreenchange', sync))
onUnmounted(() => document.removeEventListener('fullscreenchange', sync))
async function toggleFullscreen() {
  try {
    await (fullscreen.value ? document.exitFullscreen() : document.documentElement.requestFullscreen())
  } catch (error) {
    UiMessage.error(String(error))
  }
}
</script>
<template>
  <ShellHeaderBar
    class="app-header flex shrink-0"
    :menu-mode="menuMode"
    :menu-items="menuItems"
    :collapsed="collapsed"
    :is-mobile="isMobile"
    :show-breadcrumb="showBreadcrumb"
    :show-logo="settings.showLogo"
    :home="home"
    :route-path="route.path"
    :page-title="currentPageTitle"
    navigation-label="工作台导航"
    toggle-label="切换菜单"
    menu-id="pages"
    :icon-for="iconFor"
    @toggle-menu="emit('toggleMenu')"
    @select="selectMenu"
    @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)"
  >
    <template #brand="{ collapsed: brandCollapsed }">
      <ShellBrand :collapsed="brandCollapsed" />
    </template>
    <template #actions>
      <button class="icon-button" aria-label="搜索页面" title="搜索页面" @click="searching = true">
        <ShellIcon name="search" />
      </button>
      <PageAgent
        placement="header"
        :panel-position="settings.pageAgentPanelPosition"
        :icon="PageAgentIcon"
        :style="pageAgentPanelStyle"
        :scope-key="route.path"
        :identity-key="pageAgentIdentity"
        :page-title="currentPageTitle"
        :context="pageAgentContext"
        api-base="/api"
        :request-headers="pageAgentHeaders"
      />
      <Contribution v-for="item in headerContributions" :key="item.id" :entry="item" />
      <button
        v-if="canFullscreen"
        class="icon-button"
        aria-label="全屏"
        :title="fullscreen ? '退出全屏' : '全屏'"
        @click="toggleFullscreen"
      >
        <ShellIcon name="fullscreen" />
      </button>
      <UserMenu
        :account-label="account"
        :extra-commands="extraCommands"
        @extra-command="handleExtraCommand"
      />
      <button
        type="button"
        class="icon-button header-collapse-button"
        aria-label="收起顶部工具条"
        title="收起顶部工具条"
        @click="emit('collapseHeader')"
      >
        <ShellIcon name="collapse" />
      </button>
    </template>
  </ShellHeaderBar>
  <Accounts v-if="isAdmin && managing" @closed="managing = false" />
  <UiDialog v-model="switching" title="访问租户" width="min(420px,92vw)">
    <UiForm label-position="top">
      <UiFormItem label="租户">
        <UiSelect v-model="target" placeholder="选择租户">
          <UiOption v-for="item in tenants" :key="item.id" :label="`${item.name}（${item.id}）`" :value="item.id" />
        </UiSelect>
      </UiFormItem>
      <UiAlert v-if="principal?.homeTenant && principal.tenant !== principal.homeTenant" type="info" :closable="false"
        :title="`当前正在访问其他租户，选择 ${principal.homeTenant} 可恢复本租户视图`" />
    </UiForm>
    <template #footer>
      <UiButton @click="switching = false">取消</UiButton>
      <UiButton type="primary" :loading="pending" :disabled="!target || target === principal?.tenant" @click="applySwitch">切换</UiButton>
    </template>
  </UiDialog>
  <UiDialog v-model="searching" title="搜索页面" width="min(440px,92vw)" @closed="term = ''">
    <UiInput
      v-model="term"
      placeholder="搜索页面"
      :prefix-icon="'ep:search'"
      clearable
      @keyup.enter="submitSearch"
    />
    <RouterLink
      v-for="item in matches"
      :key="item.path"
      :to="item.path"
      class="block p-3 hover:text-blue-500"
      @click="searching = false"
      >{{ item.title }}</RouterLink
    >
    <UiEmpty v-if="!matches.length" description="没有匹配的页面" />
  </UiDialog>
</template>
