<script setup lang="ts">
import { computed } from 'vue'
import { Expand, Fold, FullScreen, Moon, Setting, Sunny } from '@element-plus/icons-vue'
import { settings } from '@ui-kit/host/config'
import { t } from '@zjarlin/i18n/messages'
import { homePage } from '@ui-kit/host/router'
// 顶栏业务组件由布局扩展注册表提供；共享壳只负责按顺序渲染。
import UserMenu from './UserMenu.vue'
import { iconFor } from './menuIcons.ts'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
// 槽位 token 是抽象类：既是类型也是值，`useAll` 要的是值，不能 `import type`。
import { LayoutHeaderAgentContribution, type LayoutHeaderContribution } from './extensions.ts'

/**
 * 顶栏：折叠按钮 + 面包屑 + 业务扩展 + 主题 / 全屏 / 设置 / 页面助手 / 头像。
 *
 * 所有动作都由 AdminLayout 传入：本组件不持有折叠状态，也不改路由 ——
 * 它只把「点了哪个按钮」emit 出去，方便壳在移动端与桌面端用不同语义处理。
 *
 * 顺序是规格：`设置 → 页面助手 → 头像`，页面助手必须紧贴头像左侧
 * （`ui/scripts/menu-admin.e2e.mjs` 有几何断言）。调整顺序先改测试。
 */
defineProps<{
  collapsed: boolean
  isMobile: boolean
  fullscreen: boolean
  showBreadcrumb: boolean
  headerContributions: readonly LayoutHeaderContribution[]
  routePath: string
  routeFullPath: string
  pageTitle: string
  agentIdentity: string
}>()

const emit = defineEmits<{
  toggleMenu: []
  toggleFullscreen: []
  openSettings: []
}>()

/** 面包屑第一项：首页在菜单装配完成前为 null，退回根路径与默认词条。 */
/** 顶栏助手槽位：容器里最多一个实现（`system-agent` 的布局插件），`order` 最小的生效。 */
const agents = useAll<LayoutHeaderAgentContribution>(LayoutHeaderAgentContribution)
const agent = computed(() => agents.value[0])

const home = computed(() => ({
  path: homePage.value?.path ?? '/',
  title: t(homePage.value?.title || 'app.home'),
  icon: homePage.value?.icon || 'home'
}))
</script>

<template>
  <header class="app-tool-header">
    <div class="header-navigation">
      <button class="icon-button" :aria-label="t('app.menu')" @click="emit('toggleMenu')">
        <ElIcon>
          <Expand v-if="collapsed" />
          <Fold v-else />
        </ElIcon>
      </button>
      <ElBreadcrumb v-if="showBreadcrumb" separator="/" class="app-breadcrumb">
        <ElBreadcrumbItem :to="{ path: home.path }">
          <ElIcon class="breadcrumb-icon">
            <component :is="iconFor(home.icon)" />
          </ElIcon>{{ home.title }}
        </ElBreadcrumbItem>
        <ElBreadcrumbItem v-if="routePath !== home.path">{{ pageTitle }}</ElBreadcrumbItem>
      </ElBreadcrumb>
    </div>
    <div class="header-actions">
      <component
        v-for="contribution in headerContributions"
        :is="contribution.component"
        :key="contribution.id"
        :class="contribution.className"
      />
      <button class="icon-button" :aria-label="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
        :title="t(settings.dark ? 'app.lightMode' : 'app.darkMode')" @click="settings.dark = !settings.dark">
        <ElIcon>
          <Sunny v-if="settings.dark" />
          <Moon v-else />
        </ElIcon>
      </button>
      <button v-if="!isMobile" class="icon-button"
        :aria-label="t(fullscreen ? 'app.exitFullscreen' : 'app.fullscreen')"
        :title="t(fullscreen ? 'app.exitFullscreen' : 'app.fullscreen')" @click="emit('toggleFullscreen')">
        <ElIcon>
          <FullScreen />
        </ElIcon>
      </button>
      <button class="icon-button settings-button" :aria-label="t('app.settings')" :title="t('app.settings')"
        @click="emit('openSettings')">
        <ElIcon>
          <Setting />
        </ElIcon>
      </button>
      <!-- 页面助手常驻顶栏、紧贴头像左侧：不再占页面底部（会压住分页条与画布操作区）。
           实现由 `system-agent` 的 `./layout-plugin` 贡献（`LayoutHeaderAgentContribution`），
           壳只负责按固定槽位渲染并透传页面事实 —— 未安装时这一格自然为空。
           图标用对话气泡而不是 ✦/MagicStick：左边紧邻就是主题的月亮/太阳，射线状图标
           在浅色模式下和「太阳」几乎同形，并排会被读成两个主题按钮。 -->
      <component
        :is="agent.component"
        v-if="agent"
        placement="header"
        :icon="agent.icon"
        :scope-key="routeFullPath"
        :identity-key="agentIdentity"
        :page-title="pageTitle"
        :context="{ path: routePath }"
      />
      <UserMenu />
    </div>
  </header>
</template>
