<script setup lang="ts">
import { UiDialog } from '@zjarlin/ui-overlay'
import { ref } from 'vue'
import Market from './Market.vue'
import ShellIcon from '../layout/ShellIcon.vue'

defineOptions({ name: 'MarketLauncher' })

const open = ref(false)
</script>

<template>
  <button
    type="button"
    class="icon-button market-launcher-button"
    aria-label="插件市场"
    title="插件市场"
    :aria-expanded="open"
    @click="open = true"
  >
    <ShellIcon name="market" />
  </button>
  <UiDialog
    v-model="open"
    title="插件市场"
    width="min(1080px, 96vw)"
    top="5vh"
    append-to-body
    destroy-on-close
    class="market-launcher-dialog"
  >
    <Market embedded />
  </UiDialog>
</template>
