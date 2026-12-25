<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { resolveAssetUrl, settings } from '@zjarlin/config-center/host'
import { computed, useSlots } from 'vue'
import type { LoginConfiguration } from '@zjarlin/config-center'
import { t } from '@zjarlin/i18n/host'
import { loginColors } from './presentation.ts'

const props = withDefaults(
  defineProps<{ configuration: LoginConfiguration; embedded?: boolean }>(),
  { embedded: false }
)
const slots = useSlots()
const colors = computed(() => loginColors(props.configuration))
const showHero = computed(() => {
  const { showBrand, heroTitle, heroDescription, heroImage } = props.configuration
  return props.configuration.showHero && Boolean(showBrand || heroTitle || heroDescription || heroImage || slots.hero)
})
const split = computed(() => showHero.value && props.configuration.layout === 'split')
</script>

<template>
  <component
    :is="embedded ? 'section' : 'main'"
    class="login-presentation relative isolate text-strong"
    :class="[
      `login-layout-${configuration.layout}`,
      `login-panel-${configuration.panelPosition}`,
      `login-background-${configuration.backgroundType}`,
      { 'login-without-hero': !showHero, 'login-embedded': embedded }
    ]"
    :style="colors"
  >
    <template v-if="configuration.backgroundType === 'image'">
      <img
        v-if="configuration.backgroundImage"
        class="login-backdrop absolute inset-0 z-[-1] h-full w-full object-cover"
        :src="resolveAssetUrl(configuration.backgroundImage)"
        alt=""
      />
      <div class="login-backdrop-overlay absolute inset-0 z-[-1]" aria-hidden="true" />
    </template>
    <div
      class="login-stage flex flex-col"
      :class="{
        'md:flex-row': split && configuration.panelPosition === 'right',
        'md:flex-row-reverse': split && configuration.panelPosition === 'left',
        'items-center justify-center gap-6 px-5 py-8': !split
      }"
    >
      <section
        v-if="showHero"
        class="login-hero flex min-w-0 flex-col justify-center gap-6"
        :class="split ? 'px-7 py-9 md:w-[42%] md:px-10 xl:px-18' : 'w-full max-w-[480px] items-center text-center'"
      >
        <div v-if="configuration.showBrand" class="login-brand">
          <img v-if="settings.logo" :src="resolveAssetUrl(settings.logo)" alt="" />
          <span>{{ settings.title }}</span>
        </div>
        <slot name="hero" :configuration="configuration">
          <div v-if="configuration.heroTitle || configuration.heroDescription" class="login-hero-content grid gap-3">
            <h1 v-if="configuration.heroTitle" class="m-0 whitespace-pre-line text-[28px] font-semibold leading-snug">
              {{ configuration.heroTitle }}
            </h1>
            <p v-if="configuration.heroDescription" class="login-hero-description m-0 whitespace-pre-line leading-relaxed">
              {{ configuration.heroDescription }}
            </p>
          </div>
          <img
            v-if="configuration.heroImage"
            class="login-hero-media w-full object-contain"
            :class="split ? 'max-h-[32dvh]' : 'max-h-[120px]'"
            :src="resolveAssetUrl(configuration.heroImage)"
            alt=""
          />
        </slot>
      </section>
      <section
        class="login-form-panel relative flex min-w-0 flex-col bg-surface"
        :class="split ? 'flex-1 px-7 md:px-10' : 'w-full max-w-[452px] rounded-[8px] px-6 sm:px-10 shadow-light'"
      >
        <div v-if="configuration.showThemeToggle || slots.actions" class="login-page-actions absolute right-5 top-5 flex items-center gap-2">
          <UiButton
            v-if="configuration.showThemeToggle"
            :icon="settings.dark ? 'ep:sunny' : 'ep:moon'"
            circle
            text
            :disabled="embedded"
            :aria-label="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
            :title="t(settings.dark ? 'app.lightMode' : 'app.darkMode')"
            @click="settings.dark = !settings.dark"
          />
          <slot name="actions" />
        </div>
        <div class="login-form-content m-auto w-full max-w-[380px]">
          <div v-if="configuration.showBrand && !showHero" class="login-brand login-form-brand mb-6">
            <img v-if="settings.logo" :src="resolveAssetUrl(settings.logo)" alt="" />
            <span>{{ settings.title }}</span>
          </div>
          <header v-if="configuration.formTitle || configuration.formDescription" class="login-form-heading mb-7 grid gap-2">
            <h2 v-if="configuration.formTitle" class="m-0 whitespace-pre-line text-[24px] font-semibold leading-snug">
              {{ configuration.formTitle }}
            </h2>
            <p v-if="configuration.formDescription" class="m-0 whitespace-pre-line text-body leading-relaxed">
              {{ configuration.formDescription }}
            </p>
          </header>
          <slot />
        </div>
        <footer v-if="configuration.showFooter" class="login-footer mt-7 whitespace-pre-line text-center text-[12px] text-muted leading-relaxed">
          <slot name="footer" :configuration="configuration">{{ configuration.footer }}</slot>
        </footer>
      </section>
    </div>
  </component>
</template>

<style scoped>
.login-presentation {
  --el-border-radius-base: 6px;
  min-height: 100dvh;
  background-color: var(--login-base);
  overflow-wrap: anywhere;
}

.login-embedded {
  min-height: 480px;
}

.login-backdrop-overlay {
  background: rgb(3 9 23 / var(--login-overlay));
}

.login-stage {
  min-height: inherit;
}

.login-hero {
  color: var(--login-ink);
}

.login-hero-description {
  color: var(--login-muted);
}

.login-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
}

.login-brand img {
  width: 38px;
  height: 38px;
  object-fit: contain;
  flex-shrink: 0;
}

.login-form-panel {
  padding-block: 68px 38px;
}

.login-page-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
