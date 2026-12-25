<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { settings } from '@zjarlin/config-center/host'
import LoginForm from './account/LoginForm.vue'
import { t } from '@zjarlin/i18n/host'
import LoginPresentation from './LoginPresentation.vue'
import { defineAsyncComponent, ref } from 'vue'

// 展示层（布局/品牌/背景/欢迎区）归本包，真实账号表单与验证码交互归 `@zjarlin/login-ui` 与 `@zjarlin/system-auth`。
const settingsVisible = ref(false)
const settingsOpened = ref(false)
const loadSettingsDrawer = () => import('./settings-drawer/SettingsDrawer.vue')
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
      :show-tenant="settings.login.showTenant"
      :remember-account="settings.login.rememberAccount"
    />
    <template #actions>
      <UiButton
        :icon="'ep:setting'"
        circle
        text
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
