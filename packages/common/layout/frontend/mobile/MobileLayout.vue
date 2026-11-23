<script setup lang="ts">
import { computed, inject, resolveComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t } from '@ui-kit/locales'
import { LAYOUT_REGISTRY_KEY, MOBILE_FOOTER_SLOT, MOBILE_HEADER_SLOT, useLayoutSlot } from '../extensions.ts'

const registry = inject(LAYOUT_REGISTRY_KEY, undefined)
const route = useRoute()
const router = useRouter()
const VanTabbar = resolveComponent('van-tabbar')
const VanTabbarItem = resolveComponent('van-tabbar-item')
const tabRoutes = {
  home: '/m/home',
  me: '/m/profile',
} as const

function visibleEntries(slot: typeof MOBILE_HEADER_SLOT | typeof MOBILE_FOOTER_SLOT) {
  const entries = useLayoutSlot(registry, slot)
  return computed(() => entries.value
    .filter(entry => !entry.visible || entry.visible(route))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))
}

const header = visibleEntries(MOBILE_HEADER_SLOT)
const footer = visibleEntries(MOBILE_FOOTER_SLOT)
const activeTab = computed(() => route.path === tabRoutes.me ? 'me' : 'home')

function navigateToTab(name: string | number) {
  if (name === 'home' || name === 'me') {
    void router.push(tabRoutes[name])
  }
}
</script>

<template>
  <div class="mobile-layout">
    <header v-if="$slots.header || header.length">
      <slot name="header">
        <component :is="entry.component" v-for="entry in header" :key="entry.id" :class="entry.className" />
      </slot>
    </header>
    <main class="mobile-layout-content">
      <slot><RouterView /></slot>
    </main>
    <footer>
      <slot name="footer">
        <div v-if="footer.length" class="mobile-layout-footer-contributions">
          <component
            :is="entry.component"
            v-for="entry in footer"
            :key="entry.id"
            :class="entry.className"
          />
        </div>
        <component
          :is="VanTabbar"
          :model-value="activeTab"
          :aria-label="t('mobile.navigation')"
          fixed
          placeholder
          safe-area-inset-bottom
          @change="navigateToTab"
        >
          <component :is="VanTabbarItem" name="home" icon="wap-home-o">
            {{ t('mobile.home') }}
          </component>
          <component :is="VanTabbarItem" name="me" icon="contact">
            {{ t('mobile.me') }}
          </component>
        </component>
      </slot>
    </footer>
  </div>
</template>
