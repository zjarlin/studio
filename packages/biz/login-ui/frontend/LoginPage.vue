<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { Setting } from '@element-plus/icons-vue'
import { settings } from '@ui-kit/host/config'
import LoginForm from '@ui-kit/features/account/LoginForm.vue'
import { t } from '@zjarlin/i18n/host'
import LoginPresentation from './LoginPresentation.vue'

// 展示层（布局/品牌/背景/欢迎区）归本包，真实账号表单与验证码交互归 `@ui-kit/features/account`。
defineProps<{ initialAccount?: { username: string; password: string } | null }>()
const settingsVisible = ref(false)
const settingsOpened = ref(false)
const loadSettingsDrawer = () => import('@zjarlin/layout/SettingsDrawer.vue')
const SettingsDrawer = defineAsyncComponent(loadSettingsDrawer)

function warmSettingsDrawer() {
  void loadSettingsDrawer().catch((error) => {
    console.warn('预取设置抽屉失败', error)
  })
}

function openSettings() {
  settingsOpened.value = true
  settingsVisible.value = true
}
</script>

<template>
  <LoginPresentation :configuration="settings.login">
    <LoginForm
      :initial-account="initialAccount"
      :show-tenant="settings.login.showTenant"
      :remember-account="settings.login.rememberAccount"
    />
    <template #actions>
      <ElButton
        :icon="Setting"
        circle
        :aria-label="t('login.settings')"
        :title="t('login.settings')"
        @pointerenter="warmSettingsDrawer"
        @focus="warmSettingsDrawer"
        @click="openSettings"
      />
    </template>
  </LoginPresentation>
  <SettingsDrawer v-if="settingsOpened" v-model="settingsVisible" initial-section="login" login-page />
</template>
