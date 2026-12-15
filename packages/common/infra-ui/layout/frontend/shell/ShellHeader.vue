<script setup lang="ts">
import { computed } from 'vue'
import { Expand, Fold, FullScreen, Setting } from '@element-plus/icons-vue'
import { NavigationMenu, type NavigationItem } from '@zjarlin/navigation/menu'
import { settings } from '@zjarlin/config-center/host'
import { t } from '@zjarlin/i18n/messages'
import { homePage } from '@zjarlin/navigation/router'
// 顶栏业务组件由布局扩展注册表提供；共享壳只负责按顺序渲染。
import Logo from './Logo.vue'
import UserMenu from './UserMenu.vue'
import { iconFor } from './menuIcons.ts'
import type { MenuMode } from './menuMode.ts'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
// 槽位 token 是抽象类：既是类型也是值，`useAll` 要的是值，不能 `import type`。
import { LayoutHeaderAgentContribution, type LayoutHeaderContribution } from './extensions.ts'

/**
 * 顶栏：折叠按钮 + 面包屑（或顶部菜单）+ 贡献块 + 全屏 / 设置 / 页面助手 / 头像。
 *
 * **右侧操作区里只剩三个写死的按钮**：全屏（需要 `useShellLayout` 的窗口状态）、
 * 设置（`emit('openSettings')` 归 AdminLayout）、以及头像（`UserMenu`）。
 * 其余入口一律是 `LayoutHeaderContribution`：租户选择器、插件市场、主题切换都由
 * 各自的 Fiber `contribute()` 进来，顺序只由 `Contribution.order` 决定 ——
 * 它们不需要知道壳里有几个按钮，壳也不需要认识它们。
 *
 * 所有动作都由 AdminLayout 传入：本组件不持有折叠状态，也不改路由 ——
 * 它只把「点了哪个按钮」emit 出去，方便壳在移动端与桌面端用不同语义处理。
 *
 * `menuMode === 'top'` 时这里改画「Logo + 一级菜单 + 下拉子树」，面包屑让位：
 * 顶部菜单本身就是导航，再叠一条面包屑会出现两条当前位置。折叠按钮同理不出现 ——
 * 顶栏形态没有可折叠的侧栏。
 *
 * 顺序是规格：`[贡献块] → 全屏 → 设置 → 页面助手 → 头像`，页面助手必须紧贴头像左侧
 * （`ui/scripts/menu-admin.e2e.mjs` 有几何断言）。贡献块内部再按 `order`：租户 100 →
 * 插件市场 120 → 主题 130，主题因此落在贡献块末尾（`ui/scripts/verify-plugin-market-header.mjs`
 * 断言市场入口在主题之前）。调整顺序先改测试。
 */
const props = withDefaults(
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
    /** 桌面菜单形态；`top` 时顶栏承担导航，其余形态画面包屑。 */
    menuMode?: MenuMode
    /** 顶部菜单树（`MENU_ITEMS` 同一份数据），只在 `top` 形态使用。 */
    menuItems?: NavigationItem[]
  }>(),
  {
    menuMode: 'side',
    menuItems: () => []
  }
)

const emit = defineEmits<{
  toggleMenu: []
  toggleFullscreen: []
  openSettings: []
  /** 顶部菜单选中：id 是菜单落点（完整路由或外链），由壳负责跳转。 */
  select: [id: string]
  contextmenu: [item: NavigationItem, event: MouseEvent]
}>()

const isTopMenu = computed(() => props.menuMode === 'top' && !props.isMobile)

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
  <header class="app-tool-header" :class="{ 'app-tool-header--menu': isTopMenu }">
    <div class="header-navigation">
      <template v-if="isTopMenu">
        <Logo v-if="settings.showLogo" class="app-header-logo" :collapsed="false" />
        <nav class="app-header-menu" :aria-label="t('app.navigation')">
          <NavigationMenu mode="horizontal" tone="header" :items="menuItems" :active-id="routePath"
            @select="(id: string) => emit('select', id)"
            @contextmenu="(item: NavigationItem, event: MouseEvent) => emit('contextmenu', item, event)">
            <template #icon="{ item }">
              <ElIcon :size="16">
                <component :is="iconFor(item.icon)" />
              </ElIcon>
            </template>
          </NavigationMenu>
        </nav>
      </template>
      <button v-else class="icon-button" :aria-label="t('app.menu')" @click="emit('toggleMenu')">
        <ElIcon>
          <Expand v-if="collapsed" />
          <Fold v-else />
        </ElIcon>
      </button>
      <ElBreadcrumb v-if="showBreadcrumb && !isTopMenu" separator="/" class="app-breadcrumb">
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
      <!-- 页面助手入口常驻顶栏、紧贴头像左侧：入口不再占页面底部（会压住分页条与画布操作区）；
           展开后的面板由组件自己从视口底部居中呼出，不贴着这个图标在右上角展开。
           实现由 `system-agent` 的 `./layout-plugin` 贡献（`LayoutHeaderAgentContribution`），
           壳只负责按固定槽位渲染并透传页面事实 —— 未安装时这一格自然为空。
           图标用对话气泡而不是 ✦/MagicStick：左边紧邻就是主题贡献的月亮/太阳，
           射线状图标在浅色模式下和「太阳」几乎同形，并排会被读成两个主题按钮。 -->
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
