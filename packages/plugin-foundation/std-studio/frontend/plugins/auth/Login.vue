<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { computed, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import LoginCard from '@zjarlin/login-ui/card'
import type { LoginCardCredentials } from '@zjarlin/login-ui/card'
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

const anonymousAvailable = computed(() => auth.principal.value?.anonymous === true)
function currentRouteTarget(): string {
  const raw = route.fullPath
  return raw.startsWith('/') && raw !== '/login' ? raw : '/'
}
function redirectTarget(): string {
  const raw = route.query.redirect
  const redirect = Array.isArray(raw) ? raw[0] : raw
  return typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//') && !/[\\\u0000-\u0020]/.test(redirect) ? redirect : currentRouteTarget()
}
function continueAnonymous() {
  void router.replace(redirectTarget())
}

async function login({ user, tenant, password }: LoginCardCredentials) {
  await auth.login(user, tenant, password)
  // 生产 DevTools 钩子只能在 Vue 首次求值前安装；管理员登录后整页重载一次。
  const target = redirectTarget()
  const url = new URL(location.href)
  url.hash = `#${target}`
  if (url.href !== location.href) location.replace(url.href)
  location.reload()
}
</script>

<template>
  <main :class="embedded ? 'login-embedded' : 'login-page'">
    <LoginCard :embedded="embedded" :login="login">
      <template v-if="!embedded" #header>
        <header class="login-brand">
          <AppMark :logo="settings.logo" />
          <div class="min-w-0">
            <p class="login-title">{{ title }}</p>
            <p class="login-subtitle">欢迎回来，请登录后继续使用</p>
          </div>
        </header>
      </template>
      <template #footer>
        <UiButton v-if="!embedded && anonymousAvailable" text size="small" @click="continueAnonymous">
          暂不登录，继续使用
        </UiButton>
      </template>
    </LoginCard>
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
.login-embedded {
  width: 100%;
}
</style>
