<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Check, Grid, Monitor, Setting, TrendCharts } from '@element-plus/icons-vue'

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 })

// 图标来自精确锁定的 Element Plus 图标包，用于验证多文件源码包的 npm 依赖编译链路。
const icons = {
  settings: Setting,
  monitor: Monitor,
  check: Check,
  arrow: ArrowRight,
  pulse: TrendCharts,
  layers: Grid
}

const icon = computed(() => icons[props.name as keyof typeof icons] ?? Monitor)
</script>

<template>
  <component
    :is="icon"
    class="app-icon"
    :style="{ width: `${size}px`, height: `${size}px` }"
    aria-hidden="true"
  />
</template>

<style scoped>
.app-icon {
  display: block;
  flex: none;
}
</style>
