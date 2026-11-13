<script setup lang="ts">
import { computed } from 'vue'
import { Expand, Fold, FullScreen, Moon, Setting, Sunny } from '@element-plus/icons-vue'
import { settings } from '@/config'
import { t } from '@/locales'
import { homePage } from '@/router'
import { PageAgent } from '@zjarlin/page-agent'
import UserMenu from './UserMenu.vue'
import { iconFor } from './menuIcons'

/**
 * 顶栏：折叠按钮 + 面包屑 + 主题 / 全屏 / 设置 / 页面助手 / 头像。
 *
 * 动作全部 emit 给 AdminLayout：本组件不改折叠状态，也不改路由。
 * 顺序是规格：`设置 → 页面助手 → 头像`，页面助手紧贴头像左侧
 * （`ui/scripts/menu-admin.e2e.mjs` 有几何断言）。调整顺序先改测试。
 */
defineProps<{
  collapsed: boolean
  isMobile: boolean
  fullscreen: boolean
  showBreadcrumb: boolean
  routePath: string
  routeFullPath: string
  pageTitle: string
  pageGroup: string
  agentIdentity: string
}>()

const emit = defineEmits<{
  toggleMenu: []
  toggleFullscreen: []
  openSettings: []
}>()

/** 面包屑首页项：菜单装配完成前为 null，退回根路径与默认词条。 */
const home = computed(() => ({
  path: homePage.value?.path ?? '/',
  title: t(homePage.value?.title || 'app.home'),
  icon: homePage.value?.icon || 'home'
})
</script>

<template>
  <header class="app-tool-header">
    <div class="header-navigation">
      <button class="icon-button" :aria-label="t('app.menu')" @click="emit('toggleMenu')">
        <ElIcon><Expand v-if="collapsed" /><Fold v-else /></ElIcon>
      </button>
      <ElBreadcrumb v-if="showBreadcrumb" separator="/" class="app-breadcrumb">
        <ElBreadcrumbItem :to="{ path: home.path }"
          ><ElIcon class="breadcrumb-icon"
            ><component :is="iconFor(home.icon)" /></ElIcon
          >{{ home.title }}</ElBreadcrumbItem
        >
        <ElBreadcrumbItem v-if="pageGroup">{{ pageGroup }}</ElBreadcrumbItem>
        <ElBreadcrumbItem v-if="routePath !== home.path">{{ pageTitle }}</ElBreadcrumbItem>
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
        @click="emit('toggleFullscreen')"
      >
        <ElIcon><FullScreen /></ElIcon>
      </button>
      <button
        class="icon-button settings-button"
        :aria-label="t('app.settings')"
        :title="t('app.settings')"
        @click="emit('openSettings')"
      >
        <ElIcon><Setting /></ElIcon>
      </button>
      <!-- 页面助手常驻顶栏、紧贴头像左侧：不再占页面底部（会压住分页条与画布操作区）。 -->
      <PageAgent
        placement="header"
        :scope-key="routeFullPath"
        :identity-key="agentIdentity"
        :page-title="pageTitle"
        :context="{ path: routePath }"
      />
      <UserMenu />
    </div>
  </header>
</template>
