<script setup lang="ts">
import { computed, defineAsyncComponent, ref, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, FullScreen, User, UserFilled, ArrowDown, SwitchButton, OfficeBuilding, ChatDotRound } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { service, type Registry } from '../../kernel/registry'
import type { Session } from '../auth'
import type { Settings } from '../settings'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import type { MenuMode } from '@zjarlin/layout/menu-mode'
import ShellHeaderBar from '@zjarlin/layout/ShellHeaderBar.vue'
import Contribution from './Contribution.vue'
import ShellBrand from './ShellBrand.vue'
import { flattenShellMenu, type ShellMenuItem } from './menu'
import { iconFor } from './menuIcons'
import { PageAgent } from '@zjarlin/system-agent-ui/components/page-agent'
const props = defineProps<{
  menu: ShellMenuItem[]
  menuItems: NavigationItem[]
  menuMode: MenuMode
  collapsed: boolean
  showBreadcrumb: boolean
  isMobile: boolean
}>()
const emit = defineEmits<{ toggleMenu: [] }>()
const route = useRoute()
const router = useRouter()
const { slots } = service<Registry>('std:layout')
const { logout, principal, isAdmin, switchTenant, request } = service<Session>('std:auth')
const settings = service<Settings>('std:settings')
const Accounts = defineAsyncComponent(() => import('../auth/Accounts.vue'))
const Login = defineAsyncComponent(() => import('../auth/Login.vue'))
const managing = ref(false)
const loginDialog = ref(false)
const switching = ref(false)
const tenants = ref<{id:string;name:string}[]>([])
const target = ref('')
const pending = ref(false)
async function openSwitch() {
  switching.value = true
  target.value = principal.value?.tenant ?? ''
  try { tenants.value = await request('session/tenants') } catch (error) { ElMessage.error(String(error)) }
}
async function applySwitch() {
  if (!target.value || pending.value) { return }
  pending.value = true
  try { await switchTenant(target.value); location.reload() }
  catch (error) { ElMessage.error(String(error)) }
  finally { pending.value = false }
}
const anonymous = computed(() => principal.value?.anonymous === true)
const account = computed(() => anonymous.value
  ? `免登录 · ${principal.value?.tenant ?? 'default'}`
  : `${principal.value?.user} / ${principal.value?.tenant}`)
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
    ElMessage.error(String(error))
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
  >
    <template #brand="{ collapsed: brandCollapsed }">
      <ShellBrand :collapsed="brandCollapsed" />
    </template>
    <template #actions>
      <button class="icon-button" aria-label="搜索页面" title="搜索页面" @click="searching = true">
        <ElIcon><Search /></ElIcon>
      </button>
      <PageAgent
        placement="header"
        :icon="ChatDotRound"
        :scope-key="route.path"
        :identity-key="pageAgentIdentity"
        :page-title="currentPageTitle"
        :context="pageAgentContext"
        api-base="/api"
        default-protocol="pi"
        :model-optional="true"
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
        <ElIcon><FullScreen /></ElIcon>
      </button>
      <ElDropdown v-if="!anonymous" trigger="click">
        <button class="account flex items-center gap-2" :aria-label="account" :title="account">
          <ElAvatar :size="30" :icon="UserFilled" />
          <span class="hidden md:inline max-w-44 truncate">{{ account }}</span>
          <ElIcon class="hidden md:inline"><ArrowDown /></ElIcon>
        </button>
        <template #dropdown>
          <ElDropdownMenu>
            <ElDropdownItem disabled><span class="max-w-56 break-all">{{ account }}</span></ElDropdownItem>
            <ElDropdownItem v-if="isAdmin" :icon="User" @click="managing = true">账号管理</ElDropdownItem>
            <ElDropdownItem v-if="isAdmin" :icon="OfficeBuilding" @click="openSwitch">访问租户</ElDropdownItem>
            <ElDropdownItem id="logout" :icon="SwitchButton" @click="logout">退出登录</ElDropdownItem>
          </ElDropdownMenu>
        </template>
      </ElDropdown>
      <template v-else>
        <span class="account flex items-center gap-2">
          <ElAvatar :size="30" :icon="UserFilled" />
          <span class="hidden md:inline max-w-44 truncate">{{ account }}</span>
        </span>
        <ElButton size="small" type="primary" :icon="User" @click="loginDialog = true">登录</ElButton>
      </template>
    </template>
  </ShellHeaderBar>
  <Accounts v-if="isAdmin && managing" @closed="managing = false" />
  <ElDialog v-model="loginDialog" title="登录" width="min(420px,92vw)" destroy-on-close>
    <Login embedded />
  </ElDialog>
  <ElDialog v-model="switching" title="访问租户" width="min(420px,92vw)">
    <ElForm label-position="top">
      <ElFormItem label="租户">
        <ElSelect v-model="target" placeholder="选择租户">
          <ElOption v-for="item in tenants" :key="item.id" :label="`${item.name}（${item.id}）`" :value="item.id" />
        </ElSelect>
      </ElFormItem>
      <ElAlert v-if="principal?.homeTenant && principal.tenant !== principal.homeTenant" type="info" :closable="false"
        :title="`当前正在访问其他租户，选择 ${principal.homeTenant} 可恢复本租户视图`" />
    </ElForm>
    <template #footer>
      <ElButton @click="switching = false">取消</ElButton>
      <ElButton type="primary" :loading="pending" :disabled="!target || target === principal?.tenant" @click="applySwitch">切换</ElButton>
    </template>
  </ElDialog>
  <ElDialog v-model="searching" title="搜索页面" width="min(440px,92vw)" @closed="term = ''">
    <ElInput
      v-model="term"
      placeholder="搜索页面"
      :prefix-icon="Search"
      clearable
      @keyup.enter="matches.length && ($router.push(matches[0].path), (searching = false))"
    />
    <RouterLink
      v-for="item in matches"
      :key="item.path"
      :to="item.path"
      class="block p-3 hover:text-blue-500"
      @click="searching = false"
      >{{ item.title }}</RouterLink
    >
    <ElEmpty v-if="!matches.length" description="没有匹配的页面" />
  </ElDialog>
</template>
