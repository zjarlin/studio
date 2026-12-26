<script setup lang="ts">
import { ref, useId } from 'vue'

withDefaults(defineProps<{
  content?: string
  placement?: string
  disabled?: boolean
}>(), {
  content: '',
  placement: 'top',
  disabled: false,
})

const open = ref(false)
const tooltipId = `bui-tooltip-${useId()}`

function onOpen() {
  open.value = true
}

function hide() {
  open.value = false
}

defineExpose({ onOpen, hide })
</script>

<template>
  <span
    :class="['bui-tooltip', { 'is-bottom': placement.startsWith('bottom') }]"
    @mouseenter="onOpen"
    @mouseleave="hide"
    @focusin="onOpen"
    @focusout="hide"
    @keydown.esc="hide"
  >
    <slot />
    <span
      v-if="open && content && !disabled"
      :id="tooltipId"
      class="bui-tooltip__content"
      role="tooltip"
    >{{ content }}</span>
  </span>
</template>
