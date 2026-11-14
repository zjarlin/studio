<script setup lang="ts">
import { computed } from 'vue'

// 图标全部内联为 path，避免为几个线性图标引入 @element-plus/icons-vue。
const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 })

const shapes: Record<string, string[]> = {
  settings: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3'],
  monitor: ['M3 4h18v12H3z', 'M8 20h8', 'M12 16v4'],
  check: ['M20 6 9 17l-5-5'],
  arrow: ['M5 12h14', 'm13 6 6 6-6 6'],
  pulse: ['M3 12h4l2.5-6 4 12 2.5-6H21'],
  layers: ['m12 3 9 5-9 5-9-5 9-5Z', 'm3 13 9 5 9-5', 'm3 17 9 5 9-5']
}

const paths = computed(() => shapes[props.name] ?? shapes.monitor)
const dots = computed(() => {
  if (props.name !== 'settings') return []
  return [
    { cx: 4, cy: 14 },
    { cx: 12, cy: 12 },
    { cx: 20, cy: 16 }
  ]
})
</script>

<template>
  <svg
    class="app-icon"
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(d, index) in paths" :key="index" :d="d" />
    <circle v-for="dot in dots" :key="`${dot.cx}-${dot.cy}`" :cx="dot.cx" :cy="dot.cy" r="1.7" fill="currentColor" stroke="none" />
  </svg>
</template>

<style scoped>
.app-icon {
  display: block;
  flex: none;
}
</style>
