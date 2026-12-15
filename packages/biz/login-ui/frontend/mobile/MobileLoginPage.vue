<script setup lang="ts">
// 移动端登录页：展示层对齐桌面版 LoginPresentation.vue 的配置契约
// （品牌 / 背景 / 文案 / 页脚全部读 settings.login），布局换成单列纵排——
// 品牌区 + 圆角表单卡片 + 页脚，无桌面双栏欢迎区与插画。
// 真实账号表单在 `@zjarlin/login-ui 的 MobileLoginForm.vue`。
import { computed } from 'vue'
import { resolveAssetUrl, settings } from '@zjarlin/config-center/host'
import MobileLoginForm from './MobileLoginForm.vue'
import { loginColors } from '../presentation.ts'

const configuration = computed(() => settings.login)
const colors = computed(() => loginColors(configuration.value))
const showWelcome = computed(() => configuration.value.showHero &&
  (configuration.value.heroTitle || configuration.value.heroDescription))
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
      <header v-if="configuration.showBrand || showWelcome" class="mobile-login__hero">
        <div v-if="configuration.showBrand" class="mobile-login__brand">
          <img v-if="settings.logo" :src="resolveAssetUrl(settings.logo)" alt="" />
          <span>{{ settings.title }}</span>
        </div>
        <p v-if="showWelcome && configuration.heroTitle" class="mobile-login__headline">
          {{ configuration.heroTitle }}
        </p>
        <p
          v-if="showWelcome && configuration.heroDescription"
          class="mobile-login__subline"
        >
          {{ configuration.heroDescription }}
        </p>
      </header>

      <section class="mobile-login__card rounded-[8px] bg-surface px-5 py-6 text-strong" :aria-label="configuration.formTitle || settings.title">
        <header v-if="configuration.formTitle || configuration.formDescription" class="mb-5 grid gap-2">
          <h1 v-if="configuration.formTitle" class="mobile-login__form-title m-0 text-[21px] font-semibold">
            {{ configuration.formTitle }}
          </h1>
          <p v-if="configuration.formDescription" class="mobile-login__form-description m-0 whitespace-pre-line text-body leading-relaxed">
            {{ configuration.formDescription }}
          </p>
        </header>
        <MobileLoginForm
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
  background-color: var(--login-base);
  color: var(--login-ink);
  overflow-wrap: anywhere;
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
  justify-content: center;
  padding: max(28px, env(safe-area-inset-top)) 20px max(28px, env(safe-area-inset-bottom));
}

.mobile-login__hero {
  display: grid;
  gap: 12px;
  padding: 0 4px 24px;
}

.mobile-login__brand {
  display: flex;
  align-items: center;
  gap: 11px;
  font-size: 18px;
  font-weight: 600;
}

.mobile-login__brand img {
  width: 36px;
  height: 36px;
  object-fit: contain;
  flex-shrink: 0;
}

.mobile-login__headline {
  margin: 0;
  font-size: 23px;
  font-weight: 600;
  line-height: 1.3;
  white-space: pre-line;
}

.mobile-login__subline {
  margin: 0;
  font-size: 14px;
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
