<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Lock, OfficeBuilding, User } from '@element-plus/icons-vue'
import { service } from '../../kernel/registry'
import type { Session } from './index'
import type { Settings } from '../settings'
import { appTitle } from '../settings/brand'
import AppMark from '../../AppMark.vue'

const props = defineProps<{ embedded?: boolean }>()
const auth = service<Session>('std:auth')
const route = useRoute()
const router = useRouter()
const settings = service<Settings>('std:settings')
const title = computed(() => appTitle(settings))
watchEffect(() => {
  if (!props.embedded) {
    document.title = title.value
  }
})

const tenant = ref('default')
const user = ref('admin')
const password = ref('')
const busy = ref(false)
const error = ref('')
/** 租户默认收起：普通账号直接登录默认租户，需要时再切到多租户登录。 */
const showTenant = ref(false)

const anonymousAvailable = computed(() => auth.principal.value?.anonymous === true)
function redirectTarget(): string {
  const raw = route.query.redirect
  const redirect = Array.isArray(raw) ? raw[0] : raw
  return typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//') && !/[\\\u0000-\u0020]/.test(redirect) ? redirect : '/'
}
function continueAnonymous() {
  void router.replace(redirectTarget())
}

async function submit() {
  if (busy.value) {
    return
  }
  const effectiveTenant = showTenant.value ? tenant.value.trim() : 'default'
  if (showTenant.value && !effectiveTenant) {
    error.value = '请输入租户'
    return
  }
  if (!user.value.trim()) {
    error.value = '请输入账号'
    return
  }
  if (!password.value) {
    error.value = '请输入密码'
    return
  }
  error.value = ''
  busy.value = true
  try {
    await auth.login(user.value.trim(), effectiveTenant, password.value)
    // 生产 DevTools 钩子只能在 Vue 首次求值前安装；管理员登录后整页重载一次。
    const target = redirectTarget()
    const url = new URL(location.href)
    url.hash = `#${target}`
    if (url.href !== location.href) location.replace(url.href)
    location.reload()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    password.value = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main :class="embedded ? 'login-embedded' : 'login-page'">
    <section :class="embedded ? '' : 'login-card'">
      <header v-if="!embedded" class="login-brand">
        <AppMark :logo="settings.logo" />
        <div class="min-w-0">
          <p class="login-title">{{ title }}</p>
          <p class="login-subtitle">欢迎回来，请登录后继续使用</p>
        </div>
      </header>
      <ElForm
        class="login-form"
        :size="embedded ? 'default' : 'large'"
        label-position="top"
        @submit.prevent="submit"
      >
        <ElFormItem label="账号">
          <ElInput
            v-model="user"
            :prefix-icon="User"
            placeholder="请输入账号"
            autocomplete="username"
          />
        </ElFormItem>
        <ElFormItem v-if="showTenant" label="租户">
          <ElInput
            v-model="tenant"
            :prefix-icon="OfficeBuilding"
            placeholder="请输入租户"
            autocomplete="organization"
          />
        </ElFormItem>
        <ElFormItem label="密码">
          <ElInput
            v-model="password"
            :aria-label="user === 'admin' ? '管理员密码' : '密码'"
            type="password"
            show-password
            :prefix-icon="Lock"
            :placeholder="user === 'admin' ? '请输入管理员密码' : '请输入密码'"
            autocomplete="current-password"
          />
        </ElFormItem>
        <ElAlert v-if="error" :title="error" type="error" :closable="false" class="mb-3" />
        <div id="login">
          <ElButton
            native-type="submit"
            class="w-full"
            type="primary"
            :size="embedded ? 'default' : 'large'"
            :loading="busy"
          >
            登录
          </ElButton>
        </div>
      </ElForm>
      <footer class="login-footer">
        <button type="button" class="login-switch" @click="showTenant = !showTenant">
          {{ showTenant ? '使用默认租户' : '多租户登录' }}
        </button>
        <ElButton v-if="!embedded && anonymousAvailable" text size="small" @click="continueAnonymous">
          暂不登录，继续使用
        </ElButton>
      </footer>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: 24px;
  box-sizing: border-box;
  overflow: hidden;
  background:
    radial-gradient(circle at 12% 18%, var(--el-color-primary-light-8), transparent 42%),
    radial-gradient(circle at 88% 82%, var(--el-color-primary-light-9), transparent 42%),
    var(--el-bg-color-page, #f5f7fb);
}
.login-page::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(var(--el-border-color-lighter) 1px, transparent 1px),
    linear-gradient(90deg, var(--el-border-color-lighter) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(circle at center, rgba(0, 0, 0, 0.35), transparent 72%);
}
.login-card {
  position: relative;
  width: min(420px, 100%);
  padding: 36px 32px 22px;
  box-sizing: border-box;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 20px;
  background: var(--el-bg-color-overlay, var(--el-bg-color));
  box-shadow:
    0 24px 70px -28px rgba(15, 23, 42, 0.35),
    0 2px 8px rgba(15, 23, 42, 0.04);
}
.login-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 24px;
}
.login-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}
.login-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.login-form :deep(.el-form-item) {
  margin-bottom: 16px;
}
.login-form :deep(.el-form-item__label) {
  margin-bottom: 4px;
  padding: 0;
  line-height: 1.4;
  color: var(--el-text-color-regular);
}
.login-form :deep(.el-input__wrapper) {
  border-radius: 10px;
}
.login-footer {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.login-switch {
  padding: 4px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--el-color-primary);
  font-size: 13px;
  line-height: 1.5;
  cursor: pointer;
}
.login-switch:hover {
  background: var(--el-color-primary-light-9);
}
.login-embedded {
  width: 100%;
}
</style>
