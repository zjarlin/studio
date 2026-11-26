<script setup lang="ts">
// 移动端登录页：展示层对齐桌面版 LoginPresentation.vue 的配置契约
// （品牌 / 背景 / 文案 / 页脚全部读 settings.login），布局换成单列纵排——
// 品牌区 + 圆角表单卡片 + 页脚，无桌面双栏欢迎区与插画。
// 真实账号表单在 `@ui-kit/features/account/mobile/MobileLoginForm.vue`。
import { computed } from 'vue'
import { resolveAssetUrl, settings } from '@ui-kit/host/config'
import MobileLoginForm from '@ui-kit/features/account/mobile/MobileLoginForm.vue'
import type { LoginConfiguration } from '../../../../common/infra/config-center/frontend/login.mjs'

const props = defineProps<{ initialAccount?: { username: string; password: string } | null }>()

const configuration = computed(() => settings.login)

// 与 LoginPresentation.vue 同一套明暗墨色规则：浅色背景配深字，反之配浅字。
const colors = computed(() => {
  const color = configuration.value.backgroundColor
  const channels = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16))
  const light =
    configuration.value.backgroundType !== 'image' &&
    channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114 > 165
  return {
    '--login-base': color,
    '--login-overlay': String(configuration.value.backgroundOverlay),
    '--login-ink': light ? '#15213a' : '#f4f8ff',
    '--login-muted': light ? '#40506b' : '#c3d0e4',
    '--login-card': light ? '#ffffffd9' : '#0b1530d9'
  }
})
</script>

<template>
  <main class="mobile-login" :style="colors">
    <img
      v-if="configuration.backgroundType === 'image' && configuration.backgroundImage"
      class="mobile-login__backdrop"
      :src="resolveAssetUrl(configuration.backgroundImage)"
      alt=""
    />
    <div
      v-if="configuration.backgroundType === 'image'"
      class="mobile-login__backdrop-overlay"
      aria-hidden="true"
    />

    <div class="mobile-login__body">
      <header class="mobile-login__hero">
        <div v-if="configuration.showBrand" class="mobile-login__brand">
          <img v-if="settings.logo" :src="resolveAssetUrl(settings.logo)" alt="" />
          <span>{{ settings.title }}</span>
        </div>
        <p v-if="configuration.heroTitle" class="mobile-login__headline">
          {{ configuration.heroTitle }}
        </p>
        <p
          v-if="configuration.showHero && configuration.heroDescription"
          class="mobile-login__subline"
        >
          {{ configuration.heroDescription }}
        </p>
      </header>

      <section class="mobile-login__card" :aria-label="configuration.formTitle || settings.title">
        <h1 v-if="configuration.formTitle" class="mobile-login__form-title">
          {{ configuration.formTitle }}
        </h1>
        <p v-if="configuration.formDescription" class="mobile-login__form-description">
          {{ configuration.formDescription }}
        </p>
        <MobileLoginForm
          :initial-account="initialAccount"
          :show-tenant="configuration.showTenant"
          :remember-account="configuration.rememberAccount"
        />
      </section>

      <footer v-if="configuration.showFooter" class="mobile-login__footer">
        {{ configuration.footer }}
      </footer>
    </div>
  </main>
</template>

<style scoped>
.mobile-login {
  position: relative;
  display: flex;
  min-height: 100dvh;
  isolation: isolate;
  flex-direction: column;
  background: var(--login-base);
  color: var(--login-ink);
}

.mobile-login__backdrop,
.mobile-login__backdrop-overlay {
  position: absolute;
  z-index: -1;
  inset: 0;
  width: 100%;
  height: 100%;
}

.mobile-login__backdrop {
  object-fit: cover;
}

.mobile-login__backdrop-overlay {
  background: rgb(3 9 23 / var(--login-overlay, 0.4));
}

.mobile-login__body {
  display: flex;
  width: min(100%, 480px);
  min-height: inherit;
  margin-inline: auto;
  flex-direction: column;
  padding: max(28px, env(safe-area-inset-top)) 22px max(20px, env(safe-area-inset-bottom));
  background-image: radial-gradient(ellipse at 9% 19%, color-mix(in srgb, var(--el-color-primary) 87%, transparent), transparent 103%), radial-gradient(ellipse at 16% 3%, #24b5ad20, transparent 48%)
}

.mobile-login__hero {
  padding: 18px 4px 34px;
}

.mobile-login__brand {
  display: flex;
  align-items: center;
  gap: 11px;
  font-size: 18px;
  font-weight: 650;
  letter-spacing: 0.3px;
  overflow-wrap: anywhere;
}

.mobile-login__brand img {
  width: 36px;
  height: 36px;
  object-fit: contain;
  flex-shrink: 0;
}

.mobile-login__headline {
  margin: 26px 0 0;
  font-size: 27px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: 0.02em;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.mobile-login__subline {
  margin: 10px 0 0;
  font-size: 14px;
  line-height: 1.7;
  color: var(--login-muted);
  white-space: pre-line;
}

.mobile-login__card {
  position: relative;
  /* margin-top: auto; */
  padding: 24px 20px 20px;
  border-radius: 18px;
  background: var(--login-card);
  backdrop-filter: blur(14px);
  box-shadow: 0 18px 50px #040c221f;
}

.mobile-login__form-title {
  margin: 0 0 6px;
  font-size: 21px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.mobile-login__form-description {
  margin: 0 0 18px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--login-muted);
  white-space: pre-line;
}

.mobile-login__footer {
  padding-top: 26px;
  font-size: 12px;
  line-height: 1.8;
  text-align: center;
  color: var(--login-muted);
  white-space: pre-line;
}
</style>
