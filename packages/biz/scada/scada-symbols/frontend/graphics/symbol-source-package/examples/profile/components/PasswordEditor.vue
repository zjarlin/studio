<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ busy: boolean; error: string; succeeded: boolean }>()
const emit = defineEmits<{ submit: [oldPassword: string, newPassword: string] }>()
const form = reactive({ oldPassword: '', newPassword: '', confirmPassword: '' })
const validationError = ref('')

watch(() => props.succeeded, (value) => {
  if (value) Object.assign(form, { oldPassword: '', newPassword: '', confirmPassword: '' })
})

function submit() {
  validationError.value = ''
  if (!form.oldPassword) {
    validationError.value = '请输入当前密码'
    return
  }
  if (form.newPassword.length < 6 || form.newPassword.length > 20) {
    validationError.value = '新密码长度应为 6–20 位'
    return
  }
  if (form.newPassword !== form.confirmPassword) {
    validationError.value = '两次输入的新密码不一致'
    return
  }
  if (form.oldPassword === form.newPassword) {
    validationError.value = '新密码不能与当前密码相同'
    return
  }
  emit('submit', form.oldPassword, form.newPassword)
}
</script>

<template>
  <form class="password-editor" @submit.prevent="submit">
    <div class="security-intro">
      <span class="security-intro__mark"><AppIcon name="lock" :size="20" /></span>
      <div><strong>更新登录密码</strong><p>密码通过宿主接口直接提交，不会写入画布、浏览器存储或源码图元配置。</p></div>
    </div>
    <label class="field">
      <span>当前密码 <b>*</b></span>
      <div class="field__control"><AppIcon name="key" :size="15" /><input v-model="form.oldPassword" type="password" autocomplete="current-password" /></div>
    </label>
    <label class="field">
      <span>新密码 <b>*</b></span>
      <div class="field__control"><AppIcon name="lock" :size="15" /><input v-model="form.newPassword" type="password" maxlength="20" autocomplete="new-password" /></div>
    </label>
    <label class="field">
      <span>确认新密码 <b>*</b></span>
      <div class="field__control"><AppIcon name="lock" :size="15" /><input v-model="form.confirmPassword" type="password" maxlength="20" autocomplete="new-password" /></div>
    </label>
    <div v-if="validationError || error" class="form-message form-message--error" role="alert">
      <AppIcon name="warning" :size="15" />{{ validationError || error }}
    </div>
    <div v-else-if="succeeded" class="form-message form-message--success" role="status">
      <AppIcon name="check" :size="15" />密码已更新，表单已清空
    </div>
    <button type="submit" class="button button--primary password-submit" :disabled="props.busy">
      <AppIcon name="key" :size="14" />{{ props.busy ? '更新中' : '更新密码' }}
    </button>
  </form>
</template>
