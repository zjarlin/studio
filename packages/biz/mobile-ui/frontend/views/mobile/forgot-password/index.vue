<template>
  <main
    v-meta="{
      name: '修改密码',
      parentName: '移动端',
    }"
    class="my-page forgot-password"
  >
    <OkmNavBar title="修改密码" />

    <!-- 表单：当前密码 / 新密码 / 确认新密码；提交走 PC 端个人中心同一个修改密码接口。 -->
    <van-cell-group inset class="forgot-password__form">
      <van-field
        v-model="form.oldPassword"
        label="当前密码"
        type="password"
        placeholder="请输入当前密码"
        :maxlength="MAX_PASSWORD_LENGTH"
        clearable
        required
      />
      <van-field
        v-model="form.newPassword"
        label="新密码"
        type="password"
        :placeholder="`请输入新密码（${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH}位）`"
        :maxlength="MAX_PASSWORD_LENGTH"
        clearable
        required
      />
      <van-field
        v-model="form.confirmPassword"
        label="确认新密码"
        type="password"
        placeholder="请再次输入新密码"
        :maxlength="MAX_PASSWORD_LENGTH"
        clearable
        required
        :error-message="confirmError"
      />
    </van-cell-group>

    <p v-if="feedback" class="forgot-password__feedback" role="alert">
      {{ feedback }}
    </p>

    <div class="forgot-password__actions">
      <van-button
        round
        block
        type="primary"
        :loading="saving"
        :disabled="!canSubmit"
        @click="onSave"
      >
        保存
      </van-button>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showSuccessToast } from 'vant'
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'
import { resolveSystemServices } from '@ui-kit/system-services/services'

defineOptions({ name: 'ForgotPasswordMobile', layout: 'mobile' })

// 与 PC 端个人中心 / 重置密码页共用 profile 服务，提交同一个 update-password 接口。
const { profile } = resolveSystemServices()
const router = useRouter()

const form = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
})

// 与后端 system-auth 的 passwordOf 校验保持一致，避免前端放行后接口再拒。
const MIN_PASSWORD_LENGTH = 4
const MAX_PASSWORD_LENGTH = 16

const saving = ref(false)
const feedback = ref('')

/** 确认密码不一致时在字段下方给出错误提示；为空不提示（留给禁用态表达）。 */
const confirmError = computed(() => {
  if (!form.confirmPassword || !form.newPassword) return ''
  return form.confirmPassword === form.newPassword ? '' : '两次输入的新密码不一致'
})

/** 三项都已填、新密码长度合法、两次一致且不同于旧密码才允许提交。 */
const canSubmit = computed(() => {
  return (
    !saving.value &&
    form.oldPassword.length > 0 &&
    form.newPassword.length >= MIN_PASSWORD_LENGTH &&
    form.newPassword.length <= MAX_PASSWORD_LENGTH &&
    form.newPassword === form.confirmPassword &&
    form.newPassword !== form.oldPassword
  )
})

async function onSave() {
  if (!canSubmit.value) return
  saving.value = true
  feedback.value = ''
  try {
    await profile.updateUserPassword(form.oldPassword, form.newPassword)
    showSuccessToast('密码修改成功')
    Object.assign(form, { oldPassword: '', newPassword: '', confirmPassword: '' })
    router.back()
  } catch (error) {
    console.warn('修改密码失败', error)
    feedback.value = error instanceof Error ? error.message : '修改失败，请稍后重试'
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.forgot-password {
  display: flex;
  width: 100%;
  max-width: 480px;
  min-height: 100%;
  margin-inline: auto;
  flex-direction: column;
  background: #f5f6f8;
  color: #333;
  font-family: var(--van-base-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}

.forgot-password__form {
  margin-top: 16px;
}

.forgot-password__feedback {
  margin: 12px 16px 0;
  color: #ee0a24;
  font-size: 12px;
  text-align: center;
}

.forgot-password__actions {
  padding: 32px 36px max(24px, env(safe-area-inset-bottom));
}
</style>
