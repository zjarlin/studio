<script setup lang="ts">
import { computed, inject } from 'vue'
import { useRoute } from 'vue-router'
import { LAYOUT_REGISTRY_KEY, MOBILE_FOOTER_SLOT, MOBILE_HEADER_SLOT, useLayoutSlot } from './extensions.ts'

const registry = inject(LAYOUT_REGISTRY_KEY, undefined)
const route = useRoute()

function visibleEntries(slot: typeof MOBILE_HEADER_SLOT | typeof MOBILE_FOOTER_SLOT) {
  const entries = useLayoutSlot(registry, slot)
  return computed(() => entries.value
    .filter(entry => !entry.visible || entry.visible(route))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)))
}

const header = visibleEntries(MOBILE_HEADER_SLOT)
const footer = visibleEntries(MOBILE_FOOTER_SLOT)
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
    <footer v-if="$slots.footer || footer.length">
      <slot name="footer">
        <component :is="entry.component" v-for="entry in footer" :key="entry.id" :class="entry.className" />
      </slot>
    </footer>
  </div>
</template>
