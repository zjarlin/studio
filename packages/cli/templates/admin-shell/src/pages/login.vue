<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { settings, resolveAssetUrl } from '@/config'
import { t } from '@/locales'
import { login } from '@/features/account/account'
import { safeRedirect } from '@/utils/auth'

const route = useRoute()
const router = useRouter()
const busy = ref(false)
const errorMessage = ref('')
const credentials = reactive({ username: '', password: '', tenantId: '' })
const submit = async () => {
  if (busy.value) {
    return
  }
  errorMessage.value = ''
  if (!credentials.username.trim() || !credentials.password) {
    errorMessage.value = t(
      !credentials.username.trim() ? 'account.usernameRequired' : 'account.passwordRequired'
    )
    return
  }
  busy.value = true
  try {
    await login({
      ...credentials,
      username: credentials.username.trim(),
      tenantId: credentials.tenantId.trim()
    })
    await router.replace(safeRedirect(route.query.redirect))
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : t('account.loginFailed')
  } finally {
    credentials.password = ''
    busy.value = false
  }
}
</script>

<template>
  <main class="login-page">
    <el-card class="login-card" shadow="never">
      <div class="login-brand">
        <img v-if="settings.logo" :src="resolveAssetUrl(settings.logo)" alt="" />
        <span>{{ settings.title }}</span>
      </div>
      <h1>{{ t('account.login') }}</h1>
      <p>{{ t('account.loginSubtitle') }}</p>
      <el-alert
        v-if="errorMessage"
        :title="errorMessage"
        type="error"
        :closable="false"
        show-icon
        role="alert"
      />
      <el-form label-position="top" :disabled="busy" @submit.prevent="submit">
        <el-form-item :label="t('account.username')" required>
          <el-input
            v-model="credentials.username"
            :aria-label="t('account.username')"
            autocomplete="username"
            autofocus
          />
        </el-form-item>
        <el-form-item :label="t('account.password')" required>
          <el-input
            v-model="credentials.password"
            :aria-label="t('account.password')"
            type="password"
            show-password
            autocomplete="current-password"
          />
        </el-form-item>
        <el-form-item :label="t('account.tenantId')">
          <el-input
            v-model="credentials.tenantId"
            :aria-label="t('account.tenantId')"
            autocomplete="off"
          />
        </el-form-item>
        <el-button
          class="login-submit"
          native-type="submit"
          type="primary"
          size="large"
          :loading="busy"
          >{{ t('account.login') }}</el-button
        >
      </el-form>
    </el-card>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--el-bg-color-page);
}
.login-card {
  width: min(100%, 440px);
  border-radius: 14px;
}
.login-card :deep(.el-card__body) {
  padding: 32px;
}
.login-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 18px;
  font-weight: 600;
  margin-bottom: 32px;
}
.login-brand img {
  width: 36px;
  height: 36px;
  object-fit: contain;
}
.login-card h1 {
  margin: 0 0 12px;
  font-size: 24px;
}
.login-card p {
  color: var(--el-text-color-secondary);
  line-height: 1.7;
  margin: 0 0 24px;
}
.login-card .el-alert {
  margin-bottom: 20px;
}
.login-submit {
  width: 100%;
  margin-top: 8px;
}
</style>
