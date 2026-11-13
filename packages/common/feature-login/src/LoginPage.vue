<script setup lang="ts">
import { ref } from 'vue'
import { Setting } from '@element-plus/icons-vue'
import { settings } from '@ui-kit/host/config'
import LoginForm from '@ui-kit/features/account/LoginForm.vue'
import SettingsDrawer from '@ui-kit/layout/SettingsDrawer.vue'
import { t } from './i18n'
import LoginPresentation from './LoginPresentation.vue'

// 路由页：宿主以 `component: () => import('@zjarlin/feature-login/page')` 挂载，不传 props。
// 展示层（布局/品牌/背景/欢迎区）归本包，真实账号表单与验证码交互归 `@ui-kit/features/account`。
const settingsVisible = ref(false)
</script>

<template>
  <LoginPresentation :configuration="settings.login">
    <LoginForm
      :show-tenant="settings.login.showTenant"
      :remember-account="settings.login.rememberAccount"
    />
    <template #actions>
      <ElButton
        :icon="Setting"
        circle
        :aria-label="t('login.settings')"
        :title="t('login.settings')"
        @click="settingsVisible = true"
      />
    </template>
  </LoginPresentation>
  <SettingsDrawer v-model="settingsVisible" initial-section="login" login-page />
</template>
