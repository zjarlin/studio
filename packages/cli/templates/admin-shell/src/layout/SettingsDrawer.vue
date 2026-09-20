<script setup lang="ts">
import { ref } from 'vue'
import { appConfig, resetSettings, settings, settingsSaveState } from '@/config'
import { t } from '@/locales'
import LogoPicker from './LogoPicker.vue'

const visible = defineModel<boolean>({ default: false })
const logoLoading = ref(false)
const colors = ['#409eff', '#3b82f6', '#6366f1', '#8b5cf6', '#14b8a6', '#f59e0b']

const updateThemeColor = (color: string | null) => {
  settings.themeColor = color || appConfig.themeColor
}
</script>

<template>
  <ElDrawer v-model="visible" :title="t('settings.title')" size="360px" class="settings-drawer">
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
        v-for="entry in ['showLogo', 'showBreadcrumb', 'showTagsIcon', 'uniqueOpened'] as const"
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
    </ElForm>
    <p
      class="settings-hint"
      :class="{ 'settings-error': settingsSaveState === 'error' }"
      role="status"
      aria-live="polite"
    >
      {{ t(settingsSaveState === 'error' ? 'settings.saveFailed' : 'settings.saved') }}
    </p>
    <template #footer>
      <ElButton :disabled="logoLoading" @click="resetSettings">{{ t('settings.reset') }}</ElButton>
      <ElButton type="primary" @click="visible = false">{{ t('settings.done') }}</ElButton>
    </template>
  </ElDrawer>
</template>
