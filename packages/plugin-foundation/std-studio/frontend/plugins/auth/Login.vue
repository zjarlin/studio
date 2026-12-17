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
  if (!tenant.value.trim() || !user.value.trim() || !password.value) {
    error.value = '请输入租户、账号和密码'
    return
  }
  error.value = ''
  busy.value = true
  try {
    await auth.login(user.value.trim(), tenant.value.trim(), password.value)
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
  <main :class="embedded ? '' : 'grid min-h-dvh place-items-center p-4 box-border'">
    <ElForm
      class="w-full rounded-lg bg-[var(--el-bg-color)] box-border"
      :class="embedded ? 'p-0' : 'max-w-96 p-8 shadow-sm'"
      :size="embedded ? 'default' : 'large'"
      label-position="top"
      @submit.prevent="submit"
    >
      <div v-if="!embedded" class="flex items-center gap-3 text-xl font-bold">
        <AppMark :logo="settings.logo" />{{ title }}
      </div>
      <h2 v-if="!embedded" class="mt-6 text-lg">账号登录</h2>
      <ElFormItem label="租户">
        <ElInput v-model="tenant" :prefix-icon="OfficeBuilding" placeholder="请输入租户" autocomplete="organization" />
      </ElFormItem>
      <ElFormItem label="账号">
        <ElInput v-model="user" :prefix-icon="User" placeholder="请输入账号" autocomplete="username" />
      </ElFormItem>
      <div id="login">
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
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <ElButton native-type="submit" class="w-full mt-2" type="primary" :loading="busy">登录</ElButton>
        <ElButton v-if="!embedded && anonymousAvailable" text class="w-full mt-2" @click="continueAnonymous">
          暂不登录，继续使用
        </ElButton>
      </div>
    </ElForm>
  </main>
</template>
