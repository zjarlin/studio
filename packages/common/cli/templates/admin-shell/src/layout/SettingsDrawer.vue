<script setup lang="ts">
import { ref, watch } from 'vue'
import { appConfig, resetSettings, settings, settingsSaveState } from '@/config'
import { t } from '@/locales'
import LogoPicker from './LogoPicker.vue'
import DevToolsSection from '@zjarlin/devtools/DevToolsSection.vue'
import { devtoolsVisible } from '@/utils/devtools'
import { hostComponent } from '@ui-kit/host'

const props = withDefaults(
  defineProps<{ initialSection?: 'appearance' | 'login'; loginPage?: boolean }>(),
  {
    initialSection: 'appearance',
    loginPage: false
  }
)
const visible = defineModel<boolean>({ default: false })
const section = ref(props.initialSection)
const previewVisible = ref(false)
const loginImageLoading = ref(false)
watch(visible, (open) => {
  if (open) section.value = props.initialSection
})
const logoLoading = ref(false)
watch(section, () => {
  logoLoading.value = false
  loginImageLoading.value = false
})
const colors = ['#409eff', '#3b82f6', '#6366f1', '#8b5cf6', '#14b8a6', '#f59e0b']

const updateThemeColor = (color: string | null) => {
  settings.themeColor = color || appConfig.themeColor
}
</script>

<template>
  <ElDrawer v-model="visible" :title="t('settings.title')" size="440px" class="settings-drawer">
    <ElTabs v-model="section" class="settings-tabs">
      <ElTabPane :label="t('settings.appearance')" name="appearance">
        <template v-if="section === 'appearance'">
          <p class="settings-description">{{ t('settings.description') }}</p>
          <ElForm label-position="top" class="settings-form">
            <h3>{{ t('settings.brand') }}</h3>
            <ElFormItem :label="t('settings.appTitle')">
              <ElInput v-model="settings.title" :placeholder="appConfig.title" maxlength="40" />
            </ElFormItem>
            <ElFormItem :label="t('settings.logo')">
              <LogoPicker @loading="logoLoading = $event" />
            </ElFormItem>
            <ElDivider />
            <h3>{{ t('settings.appearance') }}</h3>
            <div class="settings-row">
              <span>{{ t('settings.themeColor') }}</span>
              <ElColorPicker
                :model-value="settings.themeColor"
                :predefine="colors"
                :aria-label="t('settings.themeColor')"
                @update:model-value="updateThemeColor"
              />
            </div>
            <div class="settings-row">
              <span>{{ t('settings.dark') }}</span>
              <ElSwitch v-model="settings.dark" :aria-label="t('settings.dark')" />
            </div>
            <ElDivider />
            <h3>{{ t('settings.layout') }}</h3>
            <div
              v-for="entry in [
                'showLogo',
                'showBreadcrumb',
                'showTagsIcon',
                'uniqueOpened'
              ] as const"
              :key="entry"
              class="settings-row"
            >
              <span>{{ t(`settings.${entry}`) }}</span>
              <ElSwitch v-model="settings[entry]" :aria-label="t(`settings.${entry}`)" />
            </div>
            <div class="settings-row">
              <span>{{ t('settings.collapsed') }}</span>
              <ElSwitch v-model="settings.collapsed" :aria-label="t('settings.collapsed')" />
            </div>
            <div class="settings-row">
              <span>{{ t('settings.tagsView') }}</span>
              <ElSwitch v-model="settings.showTagsView" :aria-label="t('settings.tagsView')" />
            </div>
            <div class="settings-row">
              <span>{{ t('settings.footer') }}</span>
              <ElSwitch v-model="settings.showFooter" :aria-label="t('settings.footer')" />
            </div>
            <ElFormItem v-if="settings.showFooter" :label="t('settings.footerText')">
              <ElInput v-model="settings.footer" maxlength="100" />
            </ElFormItem>
            <!-- 线上排查入口：默认只对超级管理员可见，逻辑在 studio/packages/common/devtools。 -->
            <DevToolsSection v-if="devtoolsVisible()" />
          </ElForm>
        </template>
      </ElTabPane>
      <ElTabPane :label="t('login.tab')" name="login" lazy>
        <!-- 登录页设置面板来自 `@zjarlin/feature-login`，由宿主 `installHostPorts` 注册成组件端口：
             壳不 import 功能包，否则 ui-kit ← feature-login 成环。 -->
        <component
          :is="hostComponent('LoginSettings')"
          v-if="section === 'login'"
          :preview-available="!loginPage"
          @preview="previewVisible = true"
          @loading="loginImageLoading = $event"
        />
      </ElTabPane>
    </ElTabs>
    <p
      class="settings-hint"
      :class="{ 'settings-error': settingsSaveState === 'error' }"
      role="status"
      aria-live="polite"
    >
      {{ t(settingsSaveState === 'error' ? 'settings.saveFailed' : 'settings.saved') }}
    </p>
    <template #footer>
      <ElButton :disabled="logoLoading || loginImageLoading" @click="resetSettings">{{
        t('settings.reset')
      }}</ElButton>
      <ElButton type="primary" @click="visible = false">{{ t('settings.done') }}</ElButton>
    </template>
  </ElDrawer>
  <!-- 预览弹窗本体（含示例表单与样式）归功能包，抽屉只负责开关。 -->
  <component :is="hostComponent('LoginPreview')" v-model="previewVisible" />
</template>

<style scoped>
.settings-tabs :deep(.el-tabs__header) {
  margin-bottom: 24px;
}
</style>
