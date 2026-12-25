<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'
import { appConfig, resolveAssetUrl, settings } from '@zjarlin/config-center/host'
import { computed, ref, watch } from 'vue'

withDefaults(defineProps<{ alt?: string }>(), { alt: '' })

const attempt = ref(0)
const sources = computed(() => {
  const values = [settings.logo.trim(), appConfig.logo.trim(), '/logo.svg'].filter(Boolean)
  return [...new Set(values.map(resolveAssetUrl))]
})
const source = computed(() => sources.value[attempt.value])

watch(sources, () => {
  attempt.value = 0
})
</script>

<template>
  <img v-if="source" :src="source" :alt="alt" @error="attempt += 1" />
  <UiIcon v-else :aria-label="alt || undefined" :aria-hidden="!alt"><Icon name="ep:picture" /></UiIcon>
</template>
