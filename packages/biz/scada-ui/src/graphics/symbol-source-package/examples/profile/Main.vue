<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from './components/AppIcon.vue'
import PasswordEditor from './components/PasswordEditor.vue'
import ProfileEditor from './components/ProfileEditor.vue'
import ProfileState from './components/ProfileState.vue'
import ProfileSummary from './components/ProfileSummary.vue'
import {
  errorText,
  readProfileBundle,
  savePassword,
  saveProfile,
  uploadAvatar
} from './api/profile'
import type { PermissionInfo, ProfileData, ProfileDraft } from './data/profile'
import './styles/profile.css'

const props = withDefaults(defineProps<{
  title?: string
  subtitle?: string
}>(), {
  title: '个人中心',
  subtitle: '管理账号资料与登录安全'
})

const status = ref<'loading' | 'ready' | 'empty' | 'error'>('loading')
const profile = ref<ProfileData | null>(null)
const permissions = ref<PermissionInfo>({ roles: [], permissions: [], menus: [] })
const activeTab = ref<'basic' | 'security'>('basic')
const loadError = ref('')
const saveError = ref('')
const passwordError = ref('')
const notice = ref('')
const saving = ref(false)
const passwordSucceeded = ref(false)
let sequence = 0
let disposed = false

onMounted(load)
onBeforeUnmount(() => {
  // 卸载后任何迟到响应都不能写回已销毁的图元。
  disposed = true
  sequence += 1
})

async function load() {
  const current = ++sequence
  loadError.value = ''
  saveError.value = ''
  notice.value = ''
  if (!profile.value) status.value = 'loading'
  try {
    const result = await readProfileBundle()
    if (disposed || current !== sequence) return
    permissions.value = result.permissions
    profile.value = result.profile
    status.value = result.profile ? 'ready' : 'empty'
  } catch (error) {
    if (disposed || current !== sequence) return
    loadError.value = errorText(error, '个人资料加载失败')
    if (!profile.value) status.value = 'error'
  }
}

async function updateProfile(draft: ProfileDraft) {
  if (!profile.value || saving.value) return
  saving.value = true
  saveError.value = ''
  notice.value = ''
  try {
    let avatar = draft.avatarRemoved ? '' : profile.value.avatar
    if (draft.avatarFile) avatar = await uploadAvatar(draft.avatarFile)
    if (disposed) return
    await saveProfile(draft, avatar)
    if (disposed) return
    // 修改成功后必须强制重新读取服务端资料，不能保留缓存中的旧昵称或头像。
    await load()
    if (!disposed) notice.value = '资料已保存并从服务端重新读取'
  } catch (error) {
    if (!disposed) saveError.value = errorText(error, '资料保存失败')
  } finally {
    if (!disposed) saving.value = false
  }
}

async function updatePassword(oldPassword: string, newPassword: string) {
  if (saving.value) return
  saving.value = true
  passwordError.value = ''
  passwordSucceeded.value = false
  try {
    await savePassword(oldPassword, newPassword)
    if (!disposed) passwordSucceeded.value = true
  } catch (error) {
    if (!disposed) passwordError.value = errorText(error, '密码更新失败')
  } finally {
    if (!disposed) saving.value = false
  }
}

function selectTab(tab: 'basic' | 'security') {
  activeTab.value = tab
  saveError.value = ''
  passwordError.value = ''
  passwordSucceeded.value = false
  notice.value = ''
}
</script>

<template>
  <div class="profile-symbol" data-symbol="profile">
    <header class="profile-heading">
      <div>
        <span class="profile-heading__eyebrow">ACCOUNT WORKSPACE</span>
        <h1>{{ props.title }}</h1>
        <p>{{ props.subtitle }}</p>
      </div>
      <button type="button" class="refresh-button" :disabled="status === 'loading' || saving" aria-label="刷新个人资料" @click="load">
        <AppIcon name="refresh" :size="15" />刷新
      </button>
    </header>

    <ProfileState v-if="profile === null && (status === 'loading' || status === 'error' || status === 'empty')" :mode="status" :message="loadError" @retry="load" />

    <main v-else-if="profile" class="profile-workspace">
      <ProfileSummary :profile="profile" :permissions="permissions" />
      <section class="profile-panel" aria-label="个人资料与安全设置">
        <nav class="profile-tabs" aria-label="个人中心设置" role="tablist">
          <button type="button" role="tab" :aria-selected="activeTab === 'basic'" :class="{ active: activeTab === 'basic' }" @click="selectTab('basic')">
            <AppIcon name="edit" :size="15" />基本资料
          </button>
          <button type="button" role="tab" :aria-selected="activeTab === 'security'" :class="{ active: activeTab === 'security' }" @click="selectTab('security')">
            <AppIcon name="lock" :size="15" />账号安全
          </button>
          <span class="profile-tabs__line" :class="{ security: activeTab === 'security' }" />
        </nav>

        <div v-if="notice" class="form-message form-message--success profile-notice" role="status">
          <AppIcon name="check" :size="15" />{{ notice }}
        </div>

        <ProfileEditor v-if="activeTab === 'basic'" :profile="profile" :busy="saving" :error="saveError" @submit="updateProfile" />
        <PasswordEditor v-else :busy="saving" :error="passwordError" :succeeded="passwordSucceeded" @submit="updatePassword" />
      </section>
    </main>
  </div>
</template>
