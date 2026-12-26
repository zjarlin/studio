<script setup lang="ts">
import { computed, useSlots } from 'vue'
import { BuiIconBase } from '../icons'

const props = withDefaults(defineProps<{ size?: number | string; color?: string; name?: string }>(), {
  size: undefined,
  color: 'currentColor',
  name: 'grid'
})
const slots = useSlots()
const slotStyle = computed(() => ({
  fontSize: props.size == null
    ? undefined
    : typeof props.size === 'number' ? `${props.size}px` : props.size,
  color: props.color === 'currentColor' ? undefined : props.color
}))
</script>
<template>
  <span v-if="slots.default" class="bui-icon-slot" :style="slotStyle"><slot /></span>
  <BuiIconBase v-else :name="name" :size="size ?? 16" :color="color" />
</template>
