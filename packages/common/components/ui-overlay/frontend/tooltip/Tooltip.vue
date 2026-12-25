<script setup lang="ts">
import { ref } from 'vue'
import Icon from '@zjarlin/ui-icon/Icon.vue'
import UiTooltip from '../ui-tooltip/UiTooltip.vue'

defineOptions({ name: 'Tooltip' })

const tooltip = ref<InstanceType<typeof UiTooltip>>()

withDefaults(defineProps<{ title?: string; message?: string; icon?: string }>(), {
  title: '',
  message: '',
  icon: 'ep:question-filled',
})
</script>

<template>
  <span class="page-label-tooltip inline-flex items-center gap-1 align-middle">
    <span v-if="title">{{ title }}</span>
    <UiTooltip v-if="message" ref="tooltip" :content="message" placement="top">
      <button
        type="button"
        class="page-label-tooltip-icon inline-flex h-[24px] w-[24px] cursor-help items-center justify-center border-0 bg-transparent p-0 text-muted hover:text-primary focus-visible:text-primary"
        :aria-label="message"
        @click.stop="tooltip?.onOpen()"
        @keydown.esc.stop="tooltip?.hide()"
      >
        <Icon :icon="icon" :size="15" aria-hidden="true" />
      </button>
    </UiTooltip>
  </span>
</template>
