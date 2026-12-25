<script setup lang="ts">
// 移动端退出登录按钮：与桌面版 UserMenu.vue 同一登出协议——
// 调 `../account.ts` 的 logout()（/system/auth/logout，401/会话过期不视为失败），
// 失败不重复提示（请求层已显示原因，保留当前会话便于重试）；
// 成功后 sessionRevision 变化由宿主 App.vue 统一分流（一律回 `/login`；登录页在窄屏自动
// 渲染单列排版，设备身份不再由 `/m/` 前缀表达）。
// 二次确认用 vant Dialog：vant 由宿主编译期插件全局注册，模板直接写 van-dialog
// 走运行时解析（与 my-page 的 van-icon、登录页的 UiButton 同一机制），包内不 import vant。
import { onBeforeUnmount, ref } from 'vue'
import { t } from '@zjarlin/i18n/messages'
import { logout } from '@zjarlin/system-auth/account'
import { UiButton } from '@zjarlin/ui-overlay'

const busy = ref(false)
const confirmVisible = ref(false)

const openConfirm = () => {
  if (busy.value) {
    return
  }
  confirmVisible.value = true
}

const confirmLogout = async () => {
  busy.value = true
  try {
    await logout()
  } catch {
    // 请求层已显示失败原因，保留当前会话便于重试。
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(() => {
  confirmVisible.value = false
})
</script>

<template>
  <button
    class="mobile-logout"
    :class="{ 'is-busy': busy }"
    :disabled="busy"
    type="button"
    @click="openConfirm"
  >
    {{ busy ? t('account.loggingOut') : t('account.logout') }}
  </button>

  <van-dialog
    v-model:show="confirmVisible"
    teleport="body"
    :title="t('account.logout')"
    :message="t('account.logoutConfirm')"
    :confirm-button-text="t('account.logout')"
    :cancel-button-text="t('account.cancelLogout')"
    :close-on-click-overlay="false"
    show-cancel-button
    @confirm="confirmLogout"
  />
</template>

<style scoped>
.mobile-logout {
  display: grid;
  width: 100%;
  min-height: 46px;
  place-items: center;
  padding: 0 16px;
  border: 0;
  border-radius: 24px;
  background: #f64b49;
  color: #fff;
  font-size: 15px;
  line-height: 1.4;
  transition: background 0.15s ease, transform 0.1s ease;
}

.mobile-logout.is-busy {
  opacity: 0.7;
}

.mobile-logout:active {
  transform: scale(0.98);
}

.mobile-logout:disabled {
  cursor: not-allowed;
}
</style>
