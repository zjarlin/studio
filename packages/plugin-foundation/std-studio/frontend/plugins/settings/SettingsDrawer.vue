<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { Setting } from '@element-plus/icons-vue'
import LayoutSettingsFields from '../layout/LayoutSettingsFields.vue'
import { useAll } from '@zjarlin/cordis-ext/frontend/vue'
import { SettingsTabContribution } from '@zjarlin/layout'
import { contextKey, service } from '../../kernel/registry'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import type { Settings } from './model'
import { defaultSettings } from './model'
import { DEFAULT_THEME_COLOR } from './brand'
import LogoPicker from './LogoPicker.vue'
import AboutSection from './AboutSection.vue'

const settings = service<Settings>('std:settings')
const root = inject(contextKey)
const devtools = root?.get('std:devtools')
const open = ref(false)
const section = ref('appearance')
// 设置中心是插件页签宿主：外观/布局属于壳，其余页签由已装载插件贡献。
const extensions = useAll(SettingsTabContribution)
// 市场插件与壳分开打包，类 token 会变成两份类；稳定 Symbol 才是跨 chunk 的共享身份。
const SETTINGS_TAB_TOKEN = Symbol.for('zjarlin.layout.settings-tab')
const symbolExtensions = useAll(SETTINGS_TAB_TOKEN as never)
const pluginTabs = computed(() =>
  [...extensions.value, ...symbolExtensions.value]
    .filter((tab) => tab.visible?.() ?? true)
    .sort((left, right) => Number(left.order ?? 0) - Number(right.order ?? 0)),
)
watch(open, (value) => {
  if (value) section.value = 'appearance'
})
watch(pluginTabs, (tabs) => {
  if (section.value !== 'appearance' && !tabs.some((tab) => tab.id === section.value)) section.value = 'appearance'
})
const colors = ['#2876ef', '#409eff', '#3b82f6', '#6366f1', '#8b5cf6', '#14b8a6', '#f59e0b', '#ef4444']
const layoutLabels = {
  section: '布局',
  menuMode: '菜单形态',
  menuModes: {
    side: '侧栏树',
    columns: '双栏',
    top: '顶部菜单',
  },
  showLogo: '显示应用标识',
  showBreadcrumb: '显示面包屑',
  autoHideHeader: '顶部工具条自动隐藏（悬浮显示）',
  showTagsIcon: '显示页签图标',
  uniqueOpened: '菜单手风琴',
  collapsed: '折叠菜单',
  showTagsView: '显示多页签',
  compact: '紧凑间距',
}
const updateThemeColor = (color: string | null) => {
  settings.themeColor = color || DEFAULT_THEME_COLOR
}
const reset = () => {
  Object.assign(settings, defaultSettings())
}
</script>

<template>
  <button class="icon-button" aria-label="设置中心" title="设置中心" @click="open = true">
    <ElIcon><Setting /></ElIcon>
  </button>
  <ElDrawer v-model="open" title="设置中心" size="min(520px, 95vw)" append-to-body>
    <ElTabs v-model="section" class="settings-tabs">
    <ElTabPane label="外观与布局" name="appearance">
    <template v-if="section === 'appearance'">
    <section class="settings-section">
      <h3>应用标识</h3>
      <ElForm label-position="top">
        <ElFormItem label="应用名称">
          <ElInput v-model="settings.title" placeholder="Std Studio" maxlength="40" clearable />
        </ElFormItem>
        <ElFormItem label="应用图标">
          <LogoPicker />
        </ElFormItem>
      </ElForm>
    </section>
    <ElDivider />
    <section class="settings-section">
      <h3>外观</h3>
      <div class="settings-row">
        <span>主题颜色</span>
        <ElColorPicker
          :model-value="settings.themeColor"
          :predefine="colors"
          aria-label="主题颜色"
          @update:model-value="updateThemeColor"
        />
      </div>
      <div class="settings-row">
        <span>深色模式</span>
        <ElSwitch v-model="settings.dark" aria-label="深色模式" />
      </div>
    </section>
    <ElDivider />
    <LayoutSettingsFields
      v-model:menu-mode="settings.menuMode"
      v-model:show-logo="settings.showLogo"
      v-model:show-breadcrumb="settings.showBreadcrumb"
      v-model:auto-hide-header="settings.autoHideHeader"
      v-model:show-tags-icon="settings.showTagsIcon"
      v-model:unique-opened="settings.uniqueOpened"
      v-model:collapsed="settings.collapsed"
      v-model:show-tags-view="settings.showTagsView"
      v-model:compact="settings.compact"
      :labels="layoutLabels"
    />
    <ElDivider />
    <section class="settings-section">
      <h3>页面助手</h3>
      <div class="settings-row">
        <span>面板位置</span>
        <ElRadioGroup
          v-model="settings.pageAgentPanelPosition"
          aria-label="页面助手面板位置"
        >
          <ElRadioButton value="top">顶部</ElRadioButton>
          <ElRadioButton value="bottom">底部</ElRadioButton>
        </ElRadioGroup>
      </div>
    </section>
    <template v-if="devtools">
      <DevToolsSection :installed="devtools.installed()" />
    </template>
    <ElDivider />
    <AboutSection />
    <p class="settings-hint">修改会自动保存到服务器，并在同一登录身份的其他浏览器中同步。</p>
    </template>
    </ElTabPane>
    <ElTabPane v-for="tab in pluginTabs" :key="tab.id" :label="tab.title" :name="tab.id" lazy>
      <component :is="tab.component" v-if="open && section === tab.id" />
    </ElTabPane>
    </ElTabs>
    <template #footer>
      <ElButton v-if="section === 'appearance'" @click="reset">恢复默认</ElButton>
      <ElButton type="primary" @click="open = false">完成</ElButton>
    </template>
  </ElDrawer>
</template>

<style scoped>
/* 页签头固定在内容上方，插件表单在自己的内容区滚动。 */
.settings-tabs {
  height: 100%;
}

.settings-tabs > :deep(.el-tabs__header) {
  margin-bottom: 16px;
  flex-shrink: 0;
}

.settings-tabs > :deep(.el-tabs__content) {
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}

.settings-section h3 {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.settings-hint {
  margin: 16px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
