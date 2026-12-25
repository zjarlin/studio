<script setup lang="ts">
import { UiAlert } from '@zjarlin/ui-overlay'
import { ref, watch } from 'vue'
import type { Entry } from '../../kernel/registry'
const props = defineProps<{ entry: Entry }>()
const target = ref<HTMLElement>()
const error = ref('')
watch(
  [target, () => props.entry],
  ([host, entry], _, cleanup) => {
    error.value = ''
    if (!host || !entry.mount) {
      return
    }
    try {
      const dispose = entry.mount(host)
      cleanup(() => {
        dispose?.()
        host.replaceChildren()
      })
    } catch (e) {
      error.value = String(e)
    }
  },
  { flush: 'post' },
)
</script>
<template>
  <component v-if="entry.component" :is="entry.component" />
  <div v-else ref="target" :data-slot="entry.slot" />
  <UiAlert v-if="error" :title="error" type="error" />
</template>
