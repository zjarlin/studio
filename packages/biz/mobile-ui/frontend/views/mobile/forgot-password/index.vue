<template>
  <main
    v-meta="{
      name: '修改密码',
      path: '/m/forgot-password',
      parentName: '移动端',
      parent: '/m',
      hidden: true,
      mobileScreen: true
    }"
    class="forgot-password"
  >
    <OkmNavBar title="修改密码" />

    <!-- 表单：当前密码 / 新密码 / 确认新密码。静态页不接接口，onSave 仅本地占位。 -->
    <van-cell-group inset class="forgot-password__form">
      <van-field
        v-model="form.oldPassword"
        label="当前密码"
        type="password"
        placeholder="请输入当前密码"
        maxlength="32"
        clearable
        required
      />
      <van-field
        v-model="form.newPassword"
        label="新密码"
        type="password"
        placeholder="请输入新密码（8-32位）"
        maxlength="32"
        clearable
        required
      />
      <van-field
        v-model="form.confirmPassword"
        label="确认新密码"
        type="password"
        placeholder="请再次输入新密码"
        maxlength="32"
        clearable
        required
        :error-message="confirmError"
      />
    </van-cell-group>

    <div class="forgot-password__actions">
      <van-button
        round
        block
        type="primary"
        :disabled="!canSubmit"
        @click="onSave"
      >
        保存
      </van-button>
      <!-- 静态页：onSave 仅本地占位，接口联调时替换为修改密码请求。 -->
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import OkmNavBar from '@zjarlin/components/mobile-components/okm-nav-bar/index.vue'

defineOptions({ name: 'ForgotPasswordMobile' })

// 静态占位：接入接口后改为「校验当前密码 → 提交 newPassword」。
const form = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
})

const PASSWORD_MIN = 8

/** 确认密码不一致时在字段下方给出错误提示；为空不提示（留给禁用态表达）。 */
const confirmError = computed(() => {
  if (!form.confirmPassword || !form.newPassword) return ''
  return form.confirmPassword === form.newPassword ? '' : '两次输入的新密码不一致'
})

/** 三项都已填、新密码达到最小长度、确认密码一致才允许提交。 */
const canSubmit = computed(() => {
  return (
    form.oldPassword.length >= 1 &&
    form.newPassword.length >= PASSWORD_MIN &&
    form.confirmPassword.length >= PASSWORD_MIN &&
    form.newPassword === form.confirmPassword
  )
})

function onSave() {
  // TODO 接口联调：提交 oldPassword / newPassword，成功后 router.back()。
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

.forgot-password__actions {
  padding: 32px 36px max(24px, env(safe-area-inset-bottom));
}
</style>
