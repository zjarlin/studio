<script setup lang="ts">
import { UiDrawer, UiButton, UiTabs, UiTabPane, UiForm, UiFormItem, UiInput, UiDivider, UiColorPicker, UiSwitch, UiRadioGroup, UiRadioButton } from '@zjarlin/ui-overlay'
import { computed, inject, ref, watch } from 'vue'
import LayoutSettingsFields from '../layout/LayoutSettingsFields.vue'
import ShellIcon from '../layout/ShellIcon.vue'
import { contextKey, service } from '../../kernel/registry'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import type { UiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import type { Settings } from './model'
import { defaultSettings } from './model'
import { DEFAULT_THEME_COLOR } from './brand'
import LogoPicker from './LogoPicker.vue'
import AboutSection from './AboutSection.vue'

const settings = service<Settings>('std:settings')
const root = inject(contextKey)
const devtools = root?.get('std:devtools')
const skinRegistry = root?.get('std:ui-skins') as UiSkinRegistry | undefined
const uiStyles = computed(() => skinRegistry?.descriptors() ?? [])
const open = ref(false)
const section = ref('appearance')
// 设置中心是插件页签宿主：壳与市场插件通过 Cordis 服务共享页签目录。
type SettingsTab = {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly order?: number
  readonly visible?: () => boolean
  readonly component: unknown
}
const registry = root?.get('std:settings-tabs') as
  | { readonly tabs?: { readonly value?: readonly SettingsTab[] } }
  | undefined
const pluginTabs = computed(() =>
  [...(registry?.tabs?.value ?? [])]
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
    <ShellIcon name="settings" />
  </button>
  <UiDrawer v-model="open" title="设置中心" size="min(520px, 95vw)" append-to-body>
    <UiTabs v-model="section" class="settings-tabs">
    <UiTabPane label="外观与布局" name="appearance">
    <template v-if="section === 'appearance'">
    <section class="settings-section">
      <h3>应用标识</h3>
      <UiForm label-position="top">
        <UiFormItem label="应用名称">
          <UiInput v-model="settings.title" placeholder="Std Studio" maxlength="40" clearable />
        </UiFormItem>
        <UiFormItem label="应用图标">
          <LogoPicker />
        </UiFormItem>
      </UiForm>
    </section>
    <UiDivider />
    <section class="settings-section">
      <h3>外观</h3>
      <div class="settings-row">
        <span>主题颜色</span>
        <UiColorPicker
          :model-value="settings.themeColor"
          :predefine="colors"
          aria-label="主题颜色"
          @update:model-value="updateThemeColor"
        />
      </div>
      <div class="settings-row">
        <span>深色模式</span>
        <UiSwitch v-model="settings.dark" aria-label="深色模式" />
      </div>
      <!-- 皮肤切换只在已装多套皮肤时才有意义：只有一套时不给一个无实际选择的单选项。 -->
      <div v-if="uiStyles.length > 1" class="settings-row">
        <span>组件库风格</span>
        <UiRadioGroup v-model="settings.uiStyle" aria-label="组件库风格">
          <UiRadioButton v-for="style in uiStyles" :key="style.name" :value="style.name">
            {{ style.label }}
          </UiRadioButton>
        </UiRadioGroup>
      </div>
    </section>
    <UiDivider />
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
    <UiDivider />
    <section class="settings-section">
      <h3>页面助手</h3>
      <div class="settings-row">
        <span>面板位置</span>
        <UiRadioGroup
          v-model="settings.pageAgentPanelPosition"
          aria-label="页面助手面板位置"
        >
          <UiRadioButton value="top">顶部</UiRadioButton>
          <UiRadioButton value="bottom">底部</UiRadioButton>
        </UiRadioGroup>
      </div>
    </section>
    <template v-if="devtools">
      <DevToolsSection :installed="devtools.installed()" />
    </template>
    <UiDivider />
    <AboutSection />
    <p class="settings-hint">修改会自动保存到服务器，并在同一登录身份的其他浏览器中同步。</p>
    </template>
    </UiTabPane>
    <UiTabPane v-for="tab in pluginTabs" :key="tab.id" :label="tab.title" :name="tab.id" lazy>
      <component :is="tab.component" v-if="open && section === tab.id" />
    </UiTabPane>
    </UiTabs>
    <template #footer>
      <UiButton v-if="section === 'appearance'" @click="reset">恢复默认</UiButton>
      <UiButton type="primary" @click="open = false">完成</UiButton>
    </template>
  </UiDrawer>
</template>

<style scoped>
/* 页签头固定在内容上方，插件表单在自己的内容区滚动。 */
.settings-tabs {
  height: 100%;
}

/* 页签与内容的尺寸由无头皮肤自己给；这里只约束滚动与间隙，不绑 el-* 类。 */
.settings-tabs > :deep(.bui-tabs__header) {
  margin-bottom: 16px;
  flex-shrink: 0;
}

.settings-tabs > :deep(.bui-tabs__content) {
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
