<script setup lang="ts">
import { computed, useSlots } from 'vue'
import { BuiIconBase, resolveBuiIconPath } from '../icons'

const props = withDefaults(defineProps<{ size?: number | string; color?: string; name?: string; icon?: string }>(), {
  size: undefined,
  color: 'currentColor',
  name: 'grid',
  icon: undefined
})
const slots = useSlots()
// `<BuiIconBase :name="icon || name">` 会把 `ep:arrow-up` 这类 iconify 全名落进 BUI 路径表，
// 解析不到时只剩一个空 `<path>`，视觉上就是「图标没定义」。这里先用解析器把名字规整/兜底。
const resolvedName = computed(() => resolveBuiIconPath(props.icon || props.name))
const slotStyle = computed(() => ({
  fontSize: props.size == null
    ? undefined
    : typeof props.size === 'number' ? `${props.size}px` : props.size,
  color: props.color === 'currentColor' ? undefined : props.color
}))
</script>
<template>
  <span v-if="slots.default" class="bui-icon-slot" :style="slotStyle"><slot /></span>
  <BuiIconBase v-else :name="resolvedName" :size="size ?? 16" :color="color" />
</template>
